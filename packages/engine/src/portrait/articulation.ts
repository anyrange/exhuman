import {normals} from '../math/mesh.ts'
import {applyLashSlot} from '../studio/material-slots.ts'
import {hasHeadMaps, dentalMaterial, lashTint, lashCards} from './head-material.ts'
import {diameter} from './iris.ts'
import {lashRoot} from './cornea.ts'
import * as T from 'three'
import {random, smooth, bell} from './surface.ts'
import type {
  HeadGlobePart,
  HeadMaterialOptions,
  HeadPart,
  LashGroup,
  LashRef,
  PortraitHead,
  PortraitLayout,
} from '../types/portrait.ts'

function refresh(geo: T.BufferGeometry): void {
  geo.attributes.position.needsUpdate = true
  // These are densely packed indexed triangles. Reuse the normal buffer
  // directly when the face changes on every sample.
  const {position} = geo.attributes
  if (!geo.attributes.normal)
    geo.setAttribute(
      'normal',
      new T.BufferAttribute(new Float32Array(position.array.length), 3).setUsage(T.DynamicDrawUsage),
    )
  const normal = geo.attributes.normal
  normals(position.array, geo.index!.array, normal.array as Float32Array)
  normal.needsUpdate = true
  geo.computeBoundingSphere()
  if (geo.boundingBox) geo.computeBoundingBox()
}
function geometry(
  vertices: ArrayLike<number>,
  triangles: Uint16Array,
  uv: Float32Array,
  color?: Float32Array,
): T.BufferGeometry {
  const g = new T.BufferGeometry()
  g.setIndex(new T.BufferAttribute(triangles, 1))
  g.setAttribute('position', new T.BufferAttribute(new Float32Array(vertices.length), 3).setUsage(T.DynamicDrawUsage))
  g.setAttribute('uv', new T.BufferAttribute(uv, 2))
  if (color) g.setAttribute('color', new T.BufferAttribute(color, 3))
  return g
}

function globe(obj: T.Mesh, key: HeadGlobePart, layout: PortraitLayout): HeadPart {
  const original = obj.geometry,
    backup = obj.position.clone()
  const points = layout[(key + 'Base') as `${HeadGlobePart}Base`],
    triangles = layout[key]
  const uv = new Float32Array((points.length * 2) / 3)
  for (let k = 0, i = 0; k < points.length; k += 3, i += 2) {
    uv[i] = 0.5 + ((points[k] - backup.x) * 1000) / diameter
    uv[i + 1] = 0.5 + ((points[k + 1] - backup.y) * 1000) / diameter
  }
  const g = geometry(points, triangles, uv)
  function reset() {
    obj.geometry = original
    obj.position.copy(backup)
  }
  return {
    update(head: PortraitHead | undefined): void {
      if (!head) {
        reset()
        return
      }
      obj.geometry = g
      obj.position.set(0, 0, 0)
      ;(g.attributes.position.array as Float32Array).set(head[key])
      refresh(g)
    },
    dispose() {
      reset()
      g.dispose()
    },
  }
}

function updatePositions(g: T.BufferGeometry, vertex: ArrayLike<number>, src: ArrayLike<number>): void {
  const dst = g.attributes.position.array
  for (let i = 0, k = 0; i < vertex.length; i++) {
    const v = vertex[i] * 3
    dst[k++] = src[v]
    dst[k++] = src[v + 1]
    dst[k++] = src[v + 2]
  }
  refresh(g)
}

function dentition(group: T.Object3D, head: PortraitHead): HeadPart {
  const atlas = head.layout.teethAtlas
  if (atlas?.vertex && hasHeadMaps()) {
    const {vertex, faces, uv} = atlas
    const g = geometry(new Float32Array(3 * vertex.length), faces, uv)
    const dental = dentalMaterial()
    const mesh = new T.Mesh(g, dental.mat)
    mesh.name = 'Teeth'
    mesh.receiveShadow = true
    group.add(mesh)
    let last: Float32Array | undefined
    return {
      update(current: PortraitHead | undefined, options?: HeadMaterialOptions): void {
        if (!current) return
        dental.update(options?.creatorDental, current.anchor, options)
        if (last !== current.teeth) updatePositions(g, vertex, current.teeth)
        last = current.teeth
      },
      dispose() {
        mesh.removeFromParent()
        g.dispose()
        dental.dispose()
      },
    }
  }
  const {toothUV: uv, teeth, teethBase} = head.layout
  const rgb = new Float32Array(head.teeth.length)
  for (let i = 0, j = 0; i < uv.length; i += 2, j += 3) {
    const u = uv[i],
      v = uv[i + 1],
      z = teethBase[j + 2]
    const upper = v > 0.801
    const exposure = 0.13 + 0.75 * smooth(0.067, 0.115, z)
    // The two long UV islands contain the lower and upper dental arches.
    const enamel = v > 0.615 ? (upper ? 1 - smooth(0.925, 0.952, v) : smooth(0.701, 0.724, v)) : 0
    const depth = 0.44 + 0.56 * bell((u - 0.5) / 0.322)
    const shade = exposure * depth
    const gum = v > 0.615 ? [0.29, 0.079, 0.064] : [0.132, 0.031, 0.029]
    const tooth = [0.705, 0.643, 0.553]
    for (let k = 0; k < 3; k++) rgb[j + k] = shade * (gum[k] + enamel * (tooth[k] - gum[k]))
  }
  const g = geometry(head.teeth, teeth, uv, rgb)
  const mat = new T.MeshPhysicalMaterial({
    vertexColors: true,
    roughness: 0.92,
    specularIntensity: 0.023,
    side: T.DoubleSide,
  })
  mat.name = 'Enamel and gums'
  const mesh = new T.Mesh(g, mat)
  mesh.name = 'Teeth'
  mesh.receiveShadow = true
  group.add(mesh)
  return {
    update(current: PortraitHead | undefined): void {
      if (!current) return
      ;(g.attributes.position.array as Float32Array).set(current.teeth)
      refresh(g)
    },
    dispose() {
      mesh.removeFromParent()
      g.dispose()
      mat.dispose()
    },
  }
}

// Group close follicles on each lid once in the template. Clusters keep
// their membership through blinking and posing. Each new pose supplies
// the actual centreline, so we never drag roots towards a frozen guide.
function lashClusters(
  refs: LashRef[],
  {lashBase, strips}: PortraitLayout,
  segments: number,
): (dst: Float32Array, amount: number | undefined) => void {
  if (!lashBase) return () => {}
  const groups: LashGroup[] = [],
    rand = random(7573)
  const rows: {x: number; offset: number}[][] = [[], [], [], []]
  for (const [i, {cursor, across, top}] of refs.entries()) {
    const x = lashBase[3 * strips[cursor]] * (1 - across) + lashBase[3 * strips[cursor + 1]] * across
    rows[2 * top + Number(x > 0)].push({x, offset: 6 * (segments + 1) * i})
  }
  for (const row of rows) {
    let next = -Infinity,
      group: LashGroup | undefined
    for (const ref of row.sort((a, b) => a.x - b.x)) {
      if (ref.x > next) {
        next = ref.x + 0.00076 + 0.00112 * rand()
        group = {members: [], reach: 0.7 + 0.48 * rand(), sway: 0.0016 * (rand() - 0.5)}
        groups.push(group)
      }
      group!.members.push({...ref, follow: 0.72 + 0.26 * rand()})
    }
  }
  return (dst, amount) => {
    if (!amount) return
    for (const {members, reach, sway} of groups) {
      for (let axis = 0; axis < 3; axis++) {
        let root = 0
        for (const {offset} of members) root += (0.5 * (dst[offset + axis] + dst[offset + axis + 3])) / members.length
        for (let j = 1; j <= segments; j++) {
          const t = j / segments,
            k = j * 6 + axis
          let mean = 0
          for (const {offset} of members) mean += (0.5 * (dst[offset + k] + dst[offset + k + 3])) / members.length
          const target = root + (mean - root) * reach + (axis === 0 ? sway * t : 0)
          for (const {offset, follow} of members) {
            const i = offset + k
            const move = (target - 0.5 * (dst[i] + dst[i + 3])) * amount * follow * t
            dst[i] += move
            dst[i + 3] += move
          }
        }
      }
    }
  }
}

// Expand the actual two-column eyelash cards into tapered fibres. Each
// strip follows the LOD0 eyelash rig and the selected shape variation.
function lashFibres(group: T.Object3D, head: PortraitHead): HeadPart {
  const fallback = group.getObjectByName('Lashes') as T.Mesh<T.BufferGeometry, T.MeshStandardMaterial>
  const {strips, stripTop, stripCounts} = head.layout
  const rand = random(218782)
  const refs: LashRef[] = [],
    uv: number[] = [],
    index: number[] = [],
    rgb: number[] = []
  const segments = 10
  let cursor = 0
  for (let s = 0; s < stripCounts.length; s++) {
    const top = stripTop[s],
      steps = stripCounts[s]
    const count = top ? 2 + (rand() < 0.32 ? 1 : 0) : 1 + (rand() < 0.49 ? 1 : 0)
    for (let i = 0; i < count; i++) {
      const across = (i + 0.11 + rand() * 0.78) / count
      const drift = (rand() - 0.5) * 0.32
      const radius = (0.67 + 0.57 * rand()) * (top ? 0.000064 : 0.000032)
      const brightness = (0.63 + 0.59 * rand()) * (top ? 0.16 : 0.61)
      const length = 0.71 + 0.32 * rand()
      refs.push({cursor, steps, across, drift, radius, top, length, curl: rand()})
      for (let k = 0; k <= segments; k++) {
        const v = uv.length / 2,
          t = k / segments
        uv.push(0, t, 1, t)
        for (let j = 0; j < 6; j++) rgb.push(brightness)
        if (k) index.push(v - 2, v - 1, v, v - 1, v + 1, v)
      }
    }
    cursor += steps * 2
  }
  const g = geometry(rgb, new Uint16Array(index), new Float32Array(uv), new Float32Array(rgb))
  const cluster = lashClusters(refs, head.layout, segments)
  const obj = new T.Mesh(g, fallback.material)
  obj.name = 'Articulated lashes'
  obj.userData.upperLashes = refs.map(({top}) => !!top)
  obj.receiveShadow = true
  fallback.parent!.add(obj)
  return {
    update(current: PortraitHead | undefined, opts?: HeadMaterialOptions): void {
      const appearance = opts?.creatorLashes
      fallback.visible = !current
      obj.visible =
        !!current &&
        current.lashStyle !== 'none' &&
        (current.lashStyle === 'default' || appearance?.bEnableGrooms !== false || !hasHeadMaps())
      if (!obj.visible) return
      if (appearance) lashTint(appearance, obj.material.color)
      obj.material.roughness = appearance?.Roughness ?? 0.77
      applyLashSlot(obj.material, opts ?? {})
      const src = current!.lashes,
        dst = g.attributes.position.array as Float32Array
      const start = new T.Vector3(),
        end = start.clone(),
        bend = start.clone(),
        other = start.clone()
      function read(out: T.Vector3, offset: number, t: number): void {
        out.fromArray(src, 3 * strips[offset]).lerp(other.fromArray(src, 3 * strips[offset + 1]), t)
      }
      let i = 0
      for (const {cursor, steps, across, drift, radius, top, length, curl} of refs) {
        read(start, cursor, across)
        read(end, cursor + 2 * (steps - 1), across + drift)
        read(bend, cursor + 2 * Math.floor(steps / 2), across + drift * 0.25)
        // A smooth arc through each sparse card. Preserve the rigged tip
        // motion while reducing the sharp dip of the upper card's fold.
        end.lerp(start, 1 - length)
        const span = start.distanceTo(end)
        bend.lerp(other.lerpVectors(start, end, 0.5), 0.37)
        other.copy(start)
        lashRoot(current!.anchor, top, start)
        other.subVectors(start, other)
        end.add(other)
        bend.add(other)
        if (top) {
          // The rig rolls the upper edge several millimetres under
          // the skin at closure. Bring the fibres onto the outside arc.
          const blink = current!.raw[start.x < 0 ? current!.layout.blinkRight : current!.layout.blinkLeft]
          const roll = smooth(0.32, 1, blink)
          const forward =
            roll * 0.0032 * smooth(0.016, 0.028, Math.abs(start.x)) * smooth(0.049, 0.038, Math.abs(start.x))
          start.y += 0.00021 * roll
          start.z += forward
          bend.z += forward
          end.z += forward
          bend.y -= roll * span * 0.12
          const lift = span * (0.09 + 0.16 * curl - 0.185 * roll)
          bend.y += lift * 0.32
          end.y += lift
        }
        const extension = (appearance?.[top ? 'UpperLength' : 'LowerLength'] ?? 0.5) - 0.5
        const sweep = (appearance?.Fan ?? 0.5) - 0.5
        const curlAmount = (appearance?.Curl ?? 0.5) - 0.5
        end.lerp(start, -extension * 1.32)
        bend.lerp(start, -extension * 0.94)
        end.y += (top ? 1 : -1) * span * (curlAmount * 0.92 + extension * 0.56)
        end.x += Math.sign(start.x) * span * sweep * smooth(0.018, 0.044, Math.abs(start.x))
        bend.z += span * curlAmount * 0.3
        // Very short nasal hairs used to disappear under the fold at
        // mid-span and leave detached tips visible at oblique angles.
        const edge = Math.abs(current!.anchor[(start.x < 0 ? 938 : 4009) * 3])
        const nasal = smooth(0.0017, 0.005, Math.abs(start.x) - edge)
        bend.z = Math.max(bend.z, start.z + 0.00045 * (1 - nasal))
        bend.lerp(start, 1 - nasal)
        end.lerp(start, 1 - nasal)
        const dx = end.x - start.x,
          dy = end.y - start.y
        const thickness = (appearance?.FibreWidth ?? 0.5) - 0.5
        const scale = 1 + thickness * (thickness > 0 ? (top ? 2.2 : 5.4) : 1.36)
        const w = (radius * scale * nasal) / Math.max(0.0001, Math.hypot(dx, dy))
        for (let k = 0; k <= segments; k++) {
          const t = k / segments,
            u = 1 - t
          const x = u * u * start.x + 2 * u * t * bend.x + t * t * end.x
          const y = u * u * start.y + 2 * u * t * bend.y + t * t * end.y
          const z = u * u * start.z + 2 * u * t * bend.z + t * t * end.z
          const width = w * (1 - 0.96 * t * t)
          for (let sign = -1; sign <= 1; sign += 2) {
            dst[i++] = x + sign * width * dy
            dst[i++] = y - sign * width * dx
            dst[i++] = z
          }
        }
      }
      cluster(dst, appearance?.Clumping)
      refresh(g)
    },
    dispose() {
      obj.removeFromParent()
      g.dispose()
    },
  }
}

export function articulation(group: T.Object3D): {
  update(head: PortraitHead | undefined, opts: HeadMaterialOptions): void
  dispose(): void
} {
  let last: PortraitHead | undefined,
    parts: HeadPart[] | undefined,
    lastDental: unknown,
    lastLashes: unknown,
    hadMaterials = false
  return {
    update(head: PortraitHead | undefined, opts: HeadMaterialOptions): void {
      if (!head && !parts) return
      if (!parts)
        parts = [
          globe(group.getObjectByName('Right eye') as T.Mesh, 'eyeRight', head!.layout),
          globe(group.getObjectByName('Left eye') as T.Mesh, 'eyeLeft', head!.layout),
          dentition(group, head!),
          lashFibres(group, head!),
        ]
      if (parts.length === 4 && head?.layout.lashAtlas?.vertex && hasHeadMaps())
        parts.push(lashCards(group.getObjectByName('Brows and lashes')!, head, updatePositions))
      if (
        last !== head ||
        lastDental !== opts?.creatorDental ||
        lastLashes !== opts?.creatorLashes ||
        opts?.creatorLashes ||
        opts?.creatorMaterials ||
        hadMaterials
      ) {
        hadMaterials = !!opts?.creatorMaterials
        for (const p of parts) p.update(head, opts)
        last = head
        lastDental = opts?.creatorDental
        lastLashes = opts?.creatorLashes
      }
      group.getObjectByName('Teeth')!.visible = !!head
    },
    dispose() {
      if (parts) for (const p of parts) p.dispose()
    },
  }
}
