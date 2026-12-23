import {previewSurfaceMesh} from './preview-geometry.ts'
import {nightDesigns} from './night.ts'
import {isPullover, templates, usesPulloverGrid} from './definitions.ts'
import {contactPanels, supportsPullover} from './pullover-contact.ts'
import {easeDrape} from './drape-ease.ts'
import {restFit} from './rest-fit.ts'
import {settles, type SettleSource} from './settle-garment.ts'
import {sweaterBody, bindSweaterCollar} from './sweater-body.ts'
import {sweaterSleeves} from './sweater-sleeves.ts'
import {BufferAttribute, BufferGeometry, Group, Mesh, Vector3} from 'three'
import {cutKey, drapeKey, fitKey, readDrape} from './drape.ts'
import {bind} from './tailored-bind.ts'
import {createPoser} from '../posing/index.ts'
import {bodyColliders} from './cloth-contact.ts'
import {stretchCuts, cutPanels, heldAsCut, project} from './stretch-fit.ts'
import {normals} from '../math/mesh.ts'
import {jacketBody} from './jacket-body.ts'
import {jacketSleeves} from './jacket-sleeves.ts'
import {jacketCollar} from './jacket-collar.ts'
import {jacketBows} from './jacket-bows.ts'
import {besideHips, coincident, coverSurface, tuckUnder, type CoverSurface} from './tuck.ts'
import {shellClearance} from './shell.ts'
import {createGarmentMaterial, updateGarmentMaterial} from './shader.ts'
import type {Object3D} from 'three'
import type {GarmentItem} from '../types/state.ts'
import type {
  ColliderTree,
  DrapeRecord,
  LatticeFollow,
  PreviewShell,
  PreviewSurfaceInput,
  StretchReply,
  TailoredBody,
  TailoredCloth,
  TailoredCut,
  TailoredDrag,
  TailoredLayer,
  TailoredMesh,
  TailoredModel,
  TailoredOptions,
} from '../types/patterns.ts'

const cuts: Record<string, unknown> = {
  ...stretchCuts,
  sweater: [sweaterBody, sweaterSleeves],
  jacket: [jacketBody, jacketSleeves, jacketCollar, jacketBows],
}

// Cut in the model's spread-arm pose, even when loading a saved walking pose.
// Keep a private copy because the body solver reuses its output arrays.
function spreadArms(body: TailoredBody, model: TailoredModel): boolean {
  const wrist = body.jointNames.indexOf('hand_l') * 3,
    arm = body.jointNames.indexOf('upperarm_l') * 3
  return Math.abs(model.joints[wrist + 1] - model.joints[arm + 1]) < 0.065 && model.joints[wrist] > 0.49
}
export function fittingPose(body: TailoredBody, model: TailoredModel): TailoredModel {
  const ref = spreadArms(body, model)
    ? model
    : createPoser({...body, ...model.skin, poseSkin: null})(model.rest, 'asianFitted', {})
  return {
    ...model,
    positions: ref.positions.slice(),
    joints: ref.joints.slice(),
    rotations: ref.rotations.slice(),
    refinement: null,
  }
}

// Non-stretch layers do not retain collision triangles. Bind their display
// buffers once per gesture, leaving the pattern, pins and drape untouched.
export function garmentPreview(
  body: TailoredBody,
  model: TailoredModel,
  base: Float32Array,
  groups: Object3D[],
  shells: Map<unknown, PreviewShell> | null | undefined,
): (frame: PreviewSurfaceInput | null | undefined, pose: {positions: ArrayLike<number>}) => void {
  const ref = {positions: base, rotations: model.rotations, skin: model.skin}
  let tree: ColliderTree | undefined
  const surfaces: ((frame: PreviewSurfaceInput | null | undefined, pose: {positions: ArrayLike<number>}) => void)[] = []
  for (const group of groups)
    group.traverseVisible(mesh => {
      if (!(mesh as Mesh).isMesh) return
      const {position, normal} = (mesh as Mesh).geometry.attributes as Record<string, BufferAttribute>,
        index = (mesh as Mesh).geometry.index
      if (!position?.count || position.itemSize !== 3) return
      const p = position.array,
        n = normal?.array
      const shell = shells?.get((mesh as Mesh).geometry)
      const fitted = shell?.posePreview(shell.collision)
      let update: LatticeFollow['surface'] | undefined,
        out: Float32Array | undefined,
        shade: Float32Array | null | undefined
      surfaces.push((frame, pose) => {
        if (!out) {
          if (!frame) return
          // A knee drag needn't bind all the sleeves and trim. Check both
          // the old and new skin positions before building the lattice.
          const box = (mesh as Mesh).geometry.boundingBox
          if (frame.pose && box && !fitted) {
            let near = false
            for (let i = 0; i < base.length; i += 3) {
              const y = base[i + 1],
                v = pose.positions[i + 1]
              if (Math.max(y, v) < box.min.y - 0.04 || Math.min(y, v) > box.max.y + 0.04) continue
              const d = frame.delta
              if (Math.abs(d[i]) + Math.abs(d[i + 1]) + Math.abs(d[i + 2]) > 0.0001) {
                near = true
                break
              }
            }
            if (!near) return
          }
          if (!fitted) {
            tree ??= bodyColliders({triangles: body.triangles}, ref)[0].tree
            update = bind(body, ref, p, tree).surface
          }
          out = (p as Float32Array).slice()
          shade = n && index ? (n as Float32Array).slice() : null
        }
        if (frame) {
          if (fitted) fitted(pose, out, shade)
          else update!(frame, out)
        }
        position.array = frame ? out : p
        position.needsUpdate = true
        if (shade) {
          if (frame && !fitted) normals(out, index!.array, shade)
          normal.array = frame ? shade : n
          normal.needsUpdate = true
        }
      })
    })
  return (frame, pose) => {
    for (const update of surfaces) update(frame, pose)
  }
}

export function createTailored(
  body: TailoredBody,
  item: GarmentItem,
  {refresh, identity, prepared}: TailoredOptions = {},
) {
  const group = new Group(),
    pins = new Map<number, Float32Array>()
  let key: string,
    rest: Float32Array,
    ref: TailoredModel,
    mesh: TailoredMesh,
    cut: TailoredCut,
    pose: LatticeFollow | null,
    collar: ((frame: TailoredModel, out: Float32Array) => void) | null,
    base: Float32Array,
    positions: Float32Array,
    strain: Float32Array,
    cloth: TailoredCloth,
    last: Float32Array | null,
    drag: TailoredDrag | null,
    peak = 0,
    dirty = false
  const support = {triangles: body.triangles}
  let contacts: Float32Array | null,
    previewPositions: Float32Array | null,
    previewNormals: Float32Array | null,
    worker: Worker | null
  function cancelFit() {
    worker?.terminate()
    worker = null
  }
  function previewSurface(surface: PreviewSurfaceInput | null): void {
    if (!contacts) return
    cancelFit()
    if (!surface) {
      // The next update refits here and now, instead of handing the last preview to the stretch worker.
      previewPositions = null
      return
    }
    const {delta, scale} = surface
    const t = body.triangles,
      attr = mesh.geometry.attributes.position
    const out = (previewPositions ??= new Float32Array(positions.length))
    out.set(positions)
    let moved = false
    for (let i = 0; i < contacts.length; i += 3) {
      const f = contacts[i]
      if (f < 0) continue
      const a = t[f] * 3,
        b = t[f + 1] * 3,
        c = t[f + 2] * 3
      const u = contacts[i + 1],
        v = contacts[i + 2],
        w = 1 - u - v
      for (let j = 0; j < 3; j++) {
        out[i + j] += scale * (w * delta[a + j] + u * delta[b + j] + v * delta[c + j])
        if (out[i + j] !== positions[i + j]) moved = true
      }
    }
    // A local edit may not move any contact. After a previous displacement
    // still publish the return to zero and restore its normals.
    if (!moved && !previewNormals) return
    attr.array = out
    attr.needsUpdate = true
    const normal = mesh.geometry.attributes.normal
    previewNormals ??= normal.array as Float32Array
    if (normal.array === previewNormals) normal.array = new Float32Array(out.length)
    normals(out, cut.indices, normal.array as Float32Array)
    normal.needsUpdate = true
  }
  let cutId: string,
    settings: string,
    applied: DrapeRecord | null,
    ease: ReturnType<typeof easeDrape> | null = null,
    delta: Float32Array | null,
    original: Float32Array | null,
    rotations: Float32Array
  const stretch = !!templates[item.type].stretchFit
  const still = !stretch || settles(item.type) ? restFit({recut: isPullover(item.type)}) : null
  let supports: TailoredLayer[] = []
  let cover: CoverSurface | null | undefined,
    untucked: Float32Array | null = null,
    tucked = ''
  // The dependency follows the lower cut and fit (including its adjustments),
  // independently of dye edits and the transient pose sampled for this bake.
  function currentKey() {
    return drapeKey(
      cutId,
      item,
      undefined,
      supports.map(layer => layer.contactKey),
    )
  }
  /** What settling needs of this garment, in the pose on screen. The lengths are those of the cut. */
  function settleInput(): SettleSource {
    const fit = original ?? base
    const start = fit.slice()
    for (const [i, target] of pins) start.set(target, 3 * i)
    return {
      key: settings,
      base: fit.slice(),
      rotations: rotations.slice(),
      request: {
        type: item.type,
        positions: start,
        cut: Float32Array.from(cut.positions),
        indices: Uint32Array.from(cut.indices),
        groups: cut.groups,
        body: {positions: last!.slice(), indices: Uint32Array.from(body.triangles)},
        layers: [],
        physical: Object.fromEntries(Object.entries(item.regions).map(([name, r]) => [name, r.physical])),
        clearance: nightDesigns[item.type]?.clearance,
        pins: Uint32Array.from(pins.keys()),
      },
    }
  }
  function clear() {
    cancelFit()
    mesh?.removeFromParent()
    mesh?.geometry.dispose()
    mesh?.material.forEach(m => m.dispose())
    pins.clear()
    drag = null
  }
  function build(model: TailoredModel, signature: string, fit: string, frame: TailoredModel): void {
    // A library cut is only offered on this instance's first update. Edits
    // and later pose changes always go through the live fitter as usual.
    const initial = prepared?.(body, model, frame, item)
    prepared = null
    ref = initial?.ref ?? fittingPose(body, model)
    const next =
      initial?.cut ??
      cutPanels(body, ref as Parameters<typeof cutPanels>[1], item, cuts[item.type] as Parameters<typeof cutPanels>[3])
    const geo = new BufferGeometry<Record<string, BufferAttribute>>()
    const materials = next.groups.map(({name, start, count}, i) => {
      geo.addGroup(start, count, i)
      return createGarmentMaterial(item.regions[name].material, {
        region: name,
        type: item.type,
        preset: item.preset,
        refresh,
      })
    })
    clear()
    cut = next
    cutId = cutKey(model.restPositions, cut, item.type, fit)
    original = applied = delta = ease = null
    collar = item.type === 'sweater' ? bindSweaterCollar(body, ref, item, cut) : null
    positions = cut.positions.slice()
    contacts = initial?.contacts ?? (stretch && !body.dynamicPreview ? new Float32Array(positions.length) : null)
    previewPositions = previewNormals = null
    base = initial?.base ?? positions.slice()
    cover = undefined
    strain = new Float32Array(cut.regions.length)
    if (cut.occlusion) geo.setAttribute('occlusion', new BufferAttribute(cut.occlusion, 1))
    geo.setIndex(new BufferAttribute(cut.indices, 1))
    geo.setAttribute('position', new BufferAttribute(positions, 3))
    geo.setAttribute('uv', new BufferAttribute(cut.uv, 2))
    geo.setAttribute('strain', new BufferAttribute(strain, 1))
    mesh = new Mesh(geo, materials)
    if (!body.dynamicPreview && nightDesigns[item.type]?.preparePreview) {
      nightDesigns[item.type].preparePreview!(mesh)
      // Share the compact full index list with the fitter. A prepared
      // library cut can still belong to the worker cache.
      cut = {...cut, indices: geo.index!.array}
    } else if (!body.dynamicPreview && nightDesigns[item.type]) previewSurfaceMesh(mesh)
    mesh.castShadow = mesh.receiveShadow = true
    group.add(mesh)
    cloth = {positions, indices: cut.indices, thickness: 0.002}
    if (supportsPullover(item.type)) {
      let contact
      cloth.contactKey = [item.type, signature, cutId]
      cloth.contactSurface = () => {
        contact ??= contactPanels(item.type, cut.indices, cut.groups)
        return {positions: Array.from(contact.sample(positions)), indices: contact.indices}
      }
    }
    rest = model.restPositions
    key = signature
    pose = null
    last = initial?.base ? frame.positions.slice() : null
    dirty = true
  }
  // During a body edit the stretch panels already follow the skin.
  // Leave that preview visible while finishing the exact cut off-thread.
  // A new gesture, pose, project or garment update supersedes this job.
  function finishStretch(model: TailoredModel, fit: string): void {
    const next = fittingPose(body, model)
    const {positions: points, joints, stature, samples} = next
    const regions = Object.fromEntries(Object.entries(item.regions).map(([k, r]) => [k, {fit: r.fit}]))
    const job = (worker = new Worker(new URL('./stretch-worker.ts', import.meta.url), {type: 'module'}))
    job.onmessage = ({data}: MessageEvent<StretchReply>) => {
      if (job !== worker) return
      cancelFit()
      ref = next
      rest = model.restPositions
      pose = null
      last = points.slice()
      cutId = cutKey(rest, cut, item.type, fit)
      if (cloth.contactKey) cloth.contactKey[2] = cutId
      cut.positions = data.positions
      cut.uv.set(data.uv)
      cut.occlusion!.set(data.occlusion)
      const attrs = mesh.geometry.attributes
      attrs.uv.needsUpdate = attrs.occlusion.needsUpdate = true
      base = data.base
      contacts = data.contacts
      positions.set(base)
      publish()
      refresh?.(true)
    }
    job.onmessageerror = job.onerror = (e: Event & {message?: string}) => {
      if (job !== worker) return
      cancelFit()
      console.warn('Finishing stretch garment fit on the main thread.', e.message)
      update(model, item, 0)
      refresh?.(true)
    }
    job.postMessage({
      body: {triangles: body.triangles, jointNames: body.jointNames},
      ref: {positions: points, joints, stature, samples: {4: samples?.[4]}},
      item: {type: item.type, regions},
    })
    positions.set(previewPositions!)
    mesh.geometry.attributes.position.array = positions
    previewPositions = null
    last = null
  }
  function update(
    frame: TailoredModel,
    next: GarmentItem,
    dt: number,
    diagnostic = '',
    layers: TailoredLayer[] = [],
  ): void {
    cancelFit()
    item = next
    const model = identity?.() ?? frame
    const signature = JSON.stringify(Object.values(item.regions).map(r => r.fit))
    if (key !== signature || rest !== model.restPositions) {
      const fit = fitKey(model.restPositions, body, item)
      if (
        previewPositions &&
        key === signature &&
        fit !== cutId.slice(0, 8) &&
        model === frame &&
        !pins.size &&
        !drag &&
        !nightDesigns[item.type]?.recut &&
        spreadArms(body, model) &&
        typeof Worker !== 'undefined'
      ) {
        return finishStretch(model, fit)
      }
      if (key !== signature || fit !== cutId.slice(0, 8)) build(model, signature, fit, frame)
      else rest = model.restPositions
    }
    mesh.name = group.name = item.name
    for (let i = 0; i < cut.groups.length; i++) {
      const region = cut.groups[i].name
      updateGarmentMaterial(mesh.material[i], item.regions[region].material, {type: item.type, region, diagnostic})
    }
    const p = frame.positions
    rotations = frame.rotations
    const drape = item.drape as DrapeRecord | undefined
    if (usesPulloverGrid(item.type)) supports = layers.filter(layer => layer.contactSurface)
    settings = currentKey()
    const current = still?.choose(drape, settings, rotations, base.length, rest) ?? null
    let moved = !last || current !== applied,
      same = true
    if (current !== applied) {
      applied = current
      delta = applied ? readDrape(applied) : null
      original = applied ? new Float32Array(base.length) : null
    }
    for (let i = 0; i < p.length; i++) {
      if (!moved && last![i] !== p[i]) moved = true
      if (same && ref.positions[i] !== p[i]) same = false
      if (moved && !same) break
    }
    if (previewNormals) {
      const {position: attr, normal} = mesh.geometry.attributes
      attr.array = positions
      attr.needsUpdate = true
      normal.array = previewNormals
      normal.needsUpdate = true
      previewNormals = null
    }
    previewPositions = null
    if (!moved && !dirty) return
    if (moved) {
      if (!last) last = p.slice()
      else last.set(p)
      if (same) base.set(cut.positions)
      else {
        pose ??= bind(body, ref, cut.positions)
        pose(frame, base)
        collar?.(frame, base)
        nightDesigns[item.type]?.pose?.(cut, ref, frame, body, base, item)
      }
      const tree = bodyColliders(support, {positions: p})[0].tree
      project(tree, base, contacts, nightDesigns[item.type]?.clearance, same || heldAsCut(ref, frame))
      if (applied) {
        original!.set(base)
        // On another body or in another pose the folds follow, and may then need to clear the skin again.
        if (still?.state !== 'outdated') {
          for (let i = 0; i < base.length; i++) base[i] += delta![i]
        } else {
          pose ??= bind(body, ref, cut.positions)
          pose.drape(frame, base, delta!, applied.rotations)
          project(tree, base, null, nightDesigns[item.type]?.clearance)
          ease ??= easeDrape(cut.positions, cut.indices)
          if (ease(original!, base)) project(tree, base, null, nightDesigns[item.type]?.clearance)
        }
      }
    }
    positions.set(base)
    strain.fill(0)
    peak = 0
    function lift(index: number, target: ArrayLike<number>): void {
      const j = 3 * index,
        dx = target[0] - base[j],
        dy = target[1] - base[j + 1],
        dz = target[2] - base[j + 2]
      const length = Math.hypot(dx, dy, dz),
        radius = 0.07 + Math.min(0.1, length * 0.6)
      for (let i = 0; i < base.length; i += 3) {
        const x = base[i] - base[j],
          y = base[i + 1] - base[j + 1],
          z = base[i + 2] - base[j + 2]
        const r = (x * x + y * y + z * z) / (radius * radius)
        if (r >= 1) continue
        const f = (1 - r) ** 3
        positions[i] += f * dx
        positions[i + 1] += f * dy
        positions[i + 2] += f * dz
        strain[i / 3] = Math.max(strain[i / 3], (f * length) / radius)
        peak = Math.max(peak, strain[i / 3])
      }
    }
    for (const [i, target] of pins) lift(i, target)
    if (drag) lift(drag.index, drag.target)
    if (pins.size || drag)
      project(bodyColliders(support, {positions: p})[0].tree, positions, null, nightDesigns[item.type]?.clearance)
    publish()
  }
  // The panels over this garment, in the pose just solved. The solved positions are kept aside, so
  // that taking the outer garment off, or posing it, starts from them again.
  function tuck(
    panels: {
      readonly surface: CoverSurface
      readonly version: number
      readonly id: string
      readonly settled: boolean
      readonly around?: boolean
    }[],
  ): void {
    if (!mesh || !last || previewPositions || body.dynamicPreview) return
    // A jumper that settled over trousers hangs clear of them. Drawing them in would press them against the
    // skin. A shirt in a jacket is drawn in all the same: its sleeves are wider than the ones over them.
    const over = applied && item.type === 'trousers' ? panels.filter(panel => !panel.settled) : panels
    const attr = mesh.geometry.attributes.position
    const stamp = () => over.map(o => o.id + ':' + o.version).join() + '|' + attr.version
    if (tucked === stamp()) return
    if (untucked) positions.set(untucked)
    const before = over.length ? positions.slice() : null
    let moved = false
    // The panels of a shell share their edges, which must not part.
    const joined = over.length && nightDesigns[item.type]?.clearance === shellClearance ? coincident(cut.positions) : []
    for (const {surface, around} of over) {
      const beside = around ? cut.groups.filter(({name}) => besideHips.has(name)) : []
      const skipped = new Set<number>()
      for (const {start, count} of beside) for (let i = start; i < start + count; i++) skipped.add(cut.indices[i])
      if (tuckUnder(surface, positions, cut.indices, around ? v => skipped.has(v) : undefined, joined, around))
        moved = true
    }
    // Cloth drawn in past the edge of its cover must still clear the skin.
    if (moved)
      project(
        bodyColliders(support, {positions: last})[0].tree,
        positions,
        null,
        over.some(({around}) => around) ? 0.0013 : 0.001,
      )
    if (moved || untucked) publish()
    untucked = moved ? before : null
    tucked = stamp()
  }
  function publish() {
    untucked = null
    const g = mesh.geometry
    previewNormals = null
    g.attributes.position.needsUpdate = g.attributes.strain.needsUpdate = true
    // Section workers transfer positions and strain only. The decoder
    // computes normals on the final solved surface at playback time.
    if (!body.dynamicPreview) {
      g.computeVertexNormals()
      g.computeBoundingSphere()
      g.computeBoundingBox()
    }
    dirty = false
  }
  return {
    group,
    update,
    /** Stretch panels follow the skin of a drag. Settled folds are refitted with the garment instead. */
    get previewSurface() {
      return stretch && !applied ? previewSurface : undefined
    },
    settleInput: still ? settleInput : undefined,
    /** The garment as clothes over it touch it: before it is drawn in beneath them. */
    get worn() {
      return {positions: untucked ?? positions, indices: cut.indices}
    },
    rest: still,
    get baked() {
      return !!applied && applied === item.drape && applied.key === settings
    },
    dispose: clear,
    tuck,
    /** The panels that hide what is worn beneath, with a version that changes with their positions. */
    get cover() {
      if (!mesh) return null
      if (cover === undefined) cover = coverSurface(item.type, positions, cut.indices, cut.groups, cut.positions)
      return (
        cover && {
          surface: cover,
          version: mesh.geometry.attributes.position.version,
          id: mesh.uuid,
          settled: !!applied,
        }
      )
    },
    get cloth() {
      return cloth
    },
    get positions() {
      return positions
    },
    get active() {
      return dirty
    },
    diagnostics: () => ({strain: peak, damage: 0}),
    pick(hit: {
      object: Object3D
      face?: {a: number; b: number; c: number; materialIndex: number} | null
      point: Vector3
    }) {
      if (hit.object !== mesh || !hit.face) return
      const {a, b, c, materialIndex} = hit.face,
        local = group.worldToLocal(hit.point.clone()),
        v = new Vector3()
      const dist = (i: number) => v.fromArray(positions, i * 3).distanceToSquared(local)
      return {index: [a, b, c].sort((i, j) => dist(i) - dist(j))[0], region: cut.groups[materialIndex].name}
    },
    pull(index: number, target: ArrayLike<number>) {
      drag = {index, target}
      dirty = true
    },
    release() {
      drag = null
      dirty = true
    },
    pin(index: number, enabled?: boolean) {
      const set = enabled ?? !pins.has(index)
      if (set) pins.set(index, positions.slice(index * 3, index * 3 + 3))
      else pins.delete(index)
      dirty = true
      return set
    },
    pinIndices: () => Array.from(pins.keys()),
    reset() {
      pins.clear()
      drag = null
      dirty = true
    },
  }
}
