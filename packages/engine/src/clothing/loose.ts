import type {Intersection} from 'three'
import type {
  CollisionPose,
  ContactTree,
  DrapeRecord,
  LooseBody,
  LooseCloth,
  LooseFrame,
  LooseOptions,
  PatternLayout,
} from '../types/garments.ts'
import type {GarmentItem} from '../types/state.ts'
import {project} from './stretch-fit.ts'
import {clearLap} from './seated-pleats.ts'
import {restFit} from './rest-fit.ts'
import {
  BufferAttribute,
  BufferGeometry,
  DynamicDrawUsage,
  Group,
  LineBasicMaterial,
  LineSegments,
  Mesh,
  Quaternion,
  Vector3,
} from 'three'
import {displayMesh} from './loose-surface.ts'
import {normals} from '../math/mesh.ts'
import {bodyColliders} from './cloth-contact.ts'
import {cutKey, drapeKey, fitKey, readDrape} from './drape.ts'
import {addPleats} from './pleat-physics.ts'
import {weld} from './pattern-weld.ts'
import type {SettleSource} from './settle-garment.ts'
import {createWaistContact} from './contact.ts'
import {meshPattern, normalizePattern, updateAnchors} from './pattern.ts'
import {createGarmentMaterial, updateGarmentMaterial} from './shader.ts'

// The pose and dynamics engines overwrite the same position buffers. A frame
// object or position-array identity is not a reliable signal for BVH refits.
// Share one snapshot and collider across all garments on the same body.
const poses = new WeakMap<LooseBody, CollisionPose>()
function collisionPose(body: LooseBody, frame: LooseFrame): Pick<CollisionPose, 'version'> & Partial<CollisionPose> {
  if (body.dynamicPreview) return {version: 0}
  const {positions, triangles = body.triangles} = (frame.refinement ?? frame) as {
    positions: Float32Array
    triangles?: ArrayLike<number>
  }
  let pose = poses.get(body)
  if (!pose || pose.triangles !== triangles || pose.positions.length !== positions.length) {
    pose = {positions: positions.slice(), triangles, version: 0}
    poses.set(body, pose)
  } else {
    let i = 0
    while (i < positions.length && positions[i] === pose.positions[i]) i++
    if (i === positions.length) return pose
    pose.positions.set(positions)
    pose.version++
  }
  return pose
}

// The editor holds a surface and constraints. `settle.ts` solves how it hangs.
export function patternSurface(layout: PatternLayout, item: GarmentItem): LooseCloth {
  const n = layout.positions.length / 3
  const pinned = new Uint8Array(n)
  for (const i of layout.pins) pinned[i] = 1
  return {
    positions: layout.positions.slice(),
    indices: layout.indices,
    pinned,
    outward: true,
    thickness: item.regions.whole.physical.thickness * 0.001,
    strain: new Float32Array(n),
    damage: new Float32Array(n),
    contact: new Float32Array(n),
  }
}

// Measure the displayed solution. Never integrate an alternate trajectory.
export function measurePattern(
  cloth: Pick<LooseCloth, 'positions' | 'indices' | 'strain' | 'contact'>,
  rest: ArrayLike<number>,
  tree?: ContactTree | null,
): void {
  const {positions: p, indices: t, strain, contact} = cloth
  strain.fill(0)
  const length = (a: ArrayLike<number>, i: number, j: number) =>
    Math.hypot(a[i] - a[j], a[i + 1] - a[j + 1], a[i + 2] - a[j + 2])
  for (let k = 0; k < t.length; k += 3)
    for (let h = 0; h < 3; h++) {
      const a = t[k + h],
        b = t[k + ((h + 1) % 3)],
        d = length(rest, 3 * a, 3 * b)
      if (d < 1e-6) continue
      const value = length(p, 3 * a, 3 * b) / d - 1
      if (Math.abs(value) > Math.abs(strain[a])) strain[a] = value
      if (Math.abs(value) > Math.abs(strain[b])) strain[b] = value
    }
  if (tree)
    for (let i = 0; i < contact.length; i++) {
      contact[i] = tree.closest(p[3 * i], p[3 * i + 1], p[3 * i + 2], 0.01)
        ? Math.min(1, Math.max(0, (0.01 - Math.hypot(tree.dx, tree.dy, tree.dz)) / 0.005))
        : 0
    }
}

// Draw only the selected panel's open edges. The line belongs to the editor
// and must not intercept a pick or alter the garment's exported material.
function panelTrim(mesh: Mesh, group: {start: number; count: number}, topology: ArrayLike<number>) {
  const {position, normal} = mesh.geometry.attributes
  const border = new Map<number, number[]>()
  for (let i = group.start; i < group.start + group.count; i += 3) {
    for (let j = 0; j < 3; j++) {
      const a = topology[i + j],
        b = topology[i + ((j + 1) % 3)]
      const key = Math.min(a, b) * position.count + Math.max(a, b)
      if (!border.delete(key)) border.set(key, [a, b])
    }
  }
  const vertices = Array.from(border.values()).flat()
  const points = new BufferAttribute(new Float32Array(vertices.length * 3), 3).setUsage(DynamicDrawUsage)
  const geometry = new BufferGeometry().setAttribute('position', points)
  const material = new LineBasicMaterial({
    color: 0xffbd75,
    transparent: true,
    opacity: 0.85,
    depthWrite: false,
    toneMapped: false,
  })
  const line = new LineSegments(geometry, material)
  line.raycast = () => {}
  line.frustumCulled = false
  line.renderOrder = 5
  mesh.add(line)
  function sync() {
    for (let i = 0; i < vertices.length; i++) {
      const k = 3 * vertices[i]
      for (let j = 0; j < 3; j++) points.array[i * 3 + j] = position.array[k + j] + 0.0006 * normal.array[k + j]
    }
    points.needsUpdate = true
  }
  return {
    sync,
    dispose() {
      line.removeFromParent()
      geometry.dispose()
      material.dispose()
    },
  }
}

function surface(pattern: PatternLayout, cloth: LooseCloth, item: GarmentItem, refresh: (() => void) | undefined) {
  const geo = new BufferGeometry()
  const display = displayMesh(cloth, pattern)
  const {indices, uv, attrs: attributes} = display
  geo.setIndex(new BufferAttribute(indices, 1))
  geo.setAttribute('uv', new BufferAttribute(uv, 2))
  if (display.grain) geo.setAttribute('pleatGrain', new BufferAttribute(display.grain, 3))
  for (const [key, values] of Object.entries(attributes)) {
    const size = key === 'position' || key === 'normal' ? 3 : 1
    geo.setAttribute(key, new BufferAttribute(values, size).setUsage(DynamicDrawUsage))
  }
  const panels = pattern.groups
  const materials = panels.map(({id, start, count}, i) => {
    geo.addGroup(4 * start, 4 * count, i)
    return createGarmentMaterial((item.regions[id] ?? item.regions.whole).material, {
      region: id,
      type: item.type,
      refresh,
      pleated: !!display.grain,
    })
  })
  const mesh = new Mesh(geo, materials)
  mesh.castShadow = mesh.receiveShadow = true
  mesh.name = item.name
  let trim: ReturnType<typeof panelTrim> | null | undefined, selected: string | null | undefined
  function dress(item: GarmentItem, diagnostic: string, highlight: string | null) {
    mesh.name = item.name
    if (selected !== highlight) {
      selected = highlight
      trim?.dispose()
      const group = geo.groups[panels.findIndex(p => p.id === selected)]
      trim = group ? panelTrim(mesh, group, display.topology) : null
      trim?.sync()
    }
    for (let i = 0; i < panels.length; i++) {
      const region = panels[i].id,
        entry = item.regions[region] ?? item.regions.whole
      updateGarmentMaterial(materials[i], entry.material, {region, type: item.type, diagnostic})
    }
  }
  function sync(tree?: ContactTree | null, layers?: LooseCloth[]) {
    display.sync(tree, layers)
    normals(attributes.position, indices, attributes.normal)
    trim?.sync()
    for (const key of Object.keys(attributes)) geo.attributes[key].needsUpdate = true
    geo.computeBoundingBox()
    geo.computeBoundingSphere()
  }
  function dispose() {
    trim?.dispose()
    mesh.removeFromParent()
    geo.dispose()
    for (const mat of materials) mat.dispose()
  }
  return {mesh, sync, dress, dispose}
}

export function createLoose(
  body: LooseBody,
  item: GarmentItem,
  frame: LooseFrame,
  {refresh, layer = 0, identity}: LooseOptions = {},
) {
  const group = new Group()
  const waist = createWaistContact(body)
  const pins = new Map<number, ArrayLike<number>>()
  let pattern!: PatternLayout,
    cloth!: LooseCloth,
    draw!: ReturnType<typeof surface>,
    anchors!: Float32Array,
    rest!: ArrayLike<number>,
    cut: string | undefined,
    physical: unknown,
    pose!: ReturnType<typeof collisionPose>,
    version!: number,
    disposed = false
  let cutId!: string,
    design: unknown,
    bands: unknown,
    applied: DrapeRecord | null | undefined,
    delta: ArrayLike<number> | null | undefined,
    awake = 0,
    held: {index: number; xyz: ArrayLike<number>} | null = null,
    dirty = false,
    lastLayers: LooseCloth[] = [],
    overlay = '',
    highlight: string | null = null
  const shapeKey = () => JSON.stringify([item.pattern, item.regions.whole.fit, layer, !!frame.seated])
  function wake() {
    awake = 0.9
    dirty = true
  }
  function build(key: string, fit = fitKey(frame.restPositions, body, item)) {
    const layout = meshPattern(item.pattern as Parameters<typeof meshPattern>[0], {
      body,
      frame: body.dynamicPreview ? identity!() : frame,
      item,
      layer,
    })
    const next = patternSurface(layout, item)
    const view = surface(layout, next, item, refresh)
    draw?.dispose()
    pattern = layout
    cloth = next
    draw = view
    group.name = item.name
    group.visible = item.visible !== false
    group.add(draw.mesh)
    anchors = layout.positions.slice()
    rest = frame.restPositions
    cut = key
    // Saved garments normalize key order and fill defaults. Hash that same
    // representation once per cut so reloading keeps a valid drape.
    design = normalizePattern(item.pattern, item.type, true)
    cutId = cutKey(frame.restPositions, layout, layout.pleats ? 'pleated' : undefined, fit)
    applied = delta = null
    pins.clear()
    held = null
    wake()
  }

  function update(
    nextFrame: LooseFrame,
    nextItem: GarmentItem,
    dt: number,
    diagnostic = '',
    layers = lastLayers,
    selection: string | null = null,
    contacts = bands,
  ) {
    if (disposed) return
    frame = nextFrame
    item = nextItem
    group.name = item.name
    group.visible = item.visible !== false
    if (!group.visible) return
    bands = contacts
    lastLayers = layers
    layer = layers.length
    const key = shapeKey()
    const nextPose = collisionPose(body, frame)
    const posed = pose !== nextPose || version !== nextPose.version
    const fit = frame.restPositions === rest ? cutId.slice(0, 8) : fitKey(frame.restPositions, body, item)
    const recut = key !== cut || fit !== cutId.slice(0, 8)
    if (recut) build(key, fit)
    else rest = frame.restPositions
    if (posed || recut) {
      pose = nextPose
      version = pose.version
      updateAnchors(pattern, body, frame, anchors)
      // A settling waistband moves its own skin collider. Refresh the
      // anchors, but do not extend its lifetime on each feedback step.
      if (!dt) wake()
    }
    const settings = drapeKey(cutId, item, design, bands)
    const record = still.choose(item.drape, settings, frame.rotations, anchors.length, rest)
    if (record !== applied) {
      applied = record
      delta = record ? readDrape(record) : null
      wake()
    }
    if (physical !== settings) {
      physical = settings
      wake()
    }
    overlay = diagnostic
    highlight = selection
    draw.dress(item, overlay, highlight)
    if (posed || dirty || dt > 0) {
      cloth.thickness = item.regions.whole.physical.thickness * 0.001
      cloth.positions.set(anchors)
      if (delta) hang(cloth.positions, delta)
      for (const [i, target] of pins) cloth.positions.set(target, 3 * i)
      if (held) cloth.positions.set(held.xyz, 3 * held.index)
      waist.update(pattern, cloth, frame)
      if (body.dynamicPreview) {
        // Section workers only supply particle positions. `hangPatterns`
        // subdivides and shades them once.
        draw.mesh.geometry.attributes.position.array.set(cloth.positions)
      } else {
        const tree = bodyColliders(body, {refinement: pose} as Parameters<typeof bodyColliders>[1])[0]?.tree
        // Folds settled on another body or in another pose follow, and may then need to clear the skin again.
        if (tree && still.state === 'outdated')
          project(tree as Parameters<typeof project>[0], cloth.positions, null, cloth.thickness)
        if (pattern.lap && tree) clearLap(cloth.positions, tree as Parameters<typeof clearLap>[1], cloth.pinned)
        measurePattern(cloth, pattern.lap?.neutral ?? pattern.positions, tree)
        draw.sync(tree, layers)
      }
      dirty = false
      awake = Math.max(0, awake - dt)
    }
  }

  const still = restFit()
  const turn = new Quaternion(),
    fold = new Vector3(),
    hips = 4 * body.jointNames.indexOf('pelvis')
  /** Adds the settled folds, turned with the hips since they were settled. */
  function hang(out: Float32Array, folds: ArrayLike<number>) {
    const from = applied!.rotations
    turn.fromArray(from, hips).invert().premultiply(new Quaternion().fromArray(frame.rotations, hips))
    const turned = still.state === 'outdated'
    for (let i = 0; i < out.length; i += 3) {
      fold.fromArray(folds, i)
      if (turned) fold.applyQuaternion(turn)
      out[i] += fold.x
      out[i + 1] += fold.y
      out[i + 2] += fold.z
    }
  }
  /** What settling needs of this garment, in the pose on screen. The lengths are those of the pattern. */
  function settleInput(): SettleSource {
    const {map} = weld(pattern),
      start = anchors.slice(),
      ties: [number, number, number][] = []
    for (const [i, target] of pins) start.set(target, 3 * i)
    if (pattern.pleats) {
      const creases: number[][] = [],
        tacks: number[][] = []
      const same = Int32Array.from(map, (_, i) => i)
      addPleats(pattern as Parameters<typeof addPleats>[0], same, creases, tacks)
      for (const [left, right, , , , press] of creases) ties.push([left, right, 5 + 300 * press])
      for (const [a, b] of tacks) ties.push([a, b, 500])
    }
    return {
      key: drapeKey(cutId, item, design, bands),
      base: anchors.slice(),
      rotations: frame.rotations.slice(),
      request: {
        type: item.type,
        positions: start,
        cut: Float32Array.from(pattern.lap?.neutral ?? pattern.positions),
        indices: Uint32Array.from(pattern.indices),
        groups: pattern.groups.map(({id, start, count}) => ({name: id, start, count})),
        body: {positions: frame.positions.slice(), indices: Uint32Array.from(body.triangles)},
        layers: [],
        physical: Object.fromEntries(Object.entries(item.regions).map(([name, r]) => [name, r.physical])),
        pins: Uint32Array.from([...pattern.pins, ...pins.keys()]),
        sewn: map,
        ties,
        shape: pattern.pleats ? 1 : undefined,
        spacing: 0,
      },
    }
  }

  function pick(hit: Intersection | null | undefined) {
    if (!draw || hit?.object !== draw.mesh || !hit.face) return null
    const {materialIndex} = hit.face
    // Four display faces for each physical triangle. Pick a real particle.
    const start = Math.floor(hit.faceIndex! / 4) * 3
    const a = cloth.indices[start],
      b = cloth.indices[start + 1],
      c = cloth.indices[start + 2]
    const local = draw.mesh.worldToLocal(hit.point.clone())
    const v = new Vector3()
    let distance = Infinity,
      index = a
    for (const id of [a, b, c]) {
      const d = v.fromArray(cloth.positions, 3 * id).distanceToSquared(local)
      if (d < distance) {
        index = id
        distance = d
      }
    }
    const id = pattern.groups[materialIndex]?.id
    return {
      index,
      region: Object.hasOwn(item.regions, id) ? id : 'whole',
      panel: id,
      side: local.x > 0 ? 'left' : 'right',
    }
  }
  function pull(hit: number | Intersection, xyz: ArrayLike<number>) {
    const index = (typeof hit === 'number' ? hit : pick(hit)?.index) as number
    if (!Number.isInteger(index) || index < 0 || index >= cloth.positions.length / 3) return
    held = {index, xyz}
    cloth.positions.set(xyz, 3 * index)
    wake()
  }
  function release() {
    if (!held) return
    held = null
    wake()
  }
  function pin(index: number, enabled = true) {
    if (!Number.isInteger(index) || index < 0 || index >= cloth.pinned.length) return
    cloth.pinned[index] = Number(enabled || pattern.pins.includes(index))
    if (enabled) pins.set(index, cloth.positions.slice(3 * index, 3 * index + 3))
    else pins.delete(index)
    wake()
  }
  function repair() {
    cloth.damage.fill(0)
    wake()
  }
  function reset() {
    // The original arrangement may be far from today's animated pose.
    cut = undefined
    update(frame, item, 0, overlay, lastLayers, highlight)
  }
  function diagnostics() {
    let strain = 0,
      damage = 0,
      contact = 0
    if (cloth)
      for (let i = 0; i < cloth.strain.length; i++) {
        strain = Math.max(strain, cloth.strain[i])
        damage = Math.max(damage, cloth.damage[i])
        contact = Math.max(contact, cloth.contact[i])
      }
    return {strain, damage, contact}
  }
  function dispose() {
    disposed = true
    pins.clear()
    draw?.dispose()
    group.removeFromParent()
    held = null
    awake = 0
  }
  // The containing scene supplies inner layers on the first update. Construct
  // a ready-to-draw mesh immediately even when a caller only requests a still.
  build(shapeKey())
  draw.sync()
  return {
    group,
    update,
    pick,
    pull,
    pin,
    settleInput,
    get worn() {
      return {positions: cloth.positions, indices: cloth.indices}
    },
    rest: still,
    get baked() {
      return !!applied && applied === item.drape && applied.key === physical
    },
    pinIndices: () => Array.from(pins.keys()),
    release,
    repair,
    reset,
    dispose,
    diagnostics,
    contact: waist.contact,
    elasticEdges: waist.elasticEdges,
    get active() {
      return group.visible && (!!held || awake > 0)
    },
    get cloth() {
      return cloth
    },
  }
}
