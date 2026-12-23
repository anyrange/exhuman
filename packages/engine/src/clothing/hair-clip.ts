// A sewing button on a sprung clip. The piece is rigid and rides on the head: it is seated once on
// the strands, the moulded hair or the bare scalp, in the portrait's own frame, and then follows
// the skull through every pose. It has no index buffer, so the hair solver never sees it as cloth.
import {
  BufferGeometry,
  ExtrudeGeometry,
  Float32BufferAttribute,
  Group,
  LatheGeometry,
  Matrix4,
  Mesh,
  MeshPhysicalMaterial,
  Path,
  Shape,
  TubeGeometry,
  Vector2,
  Vector3,
  QuadraticBezierCurve3,
} from 'three'
import type {Intersection, MeshStandardMaterial} from 'three'
import {toCreasedNormals} from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import {clipParts} from './hair-clip-fit.ts'
import {createMetal, updateMetal} from './metal.ts'
import type {ClipFit} from './hair-clip-fit.ts'
import type {MetalFinish} from '../types/damage.ts'
import type {GarmentItem} from '../types/state.ts'

// ---------------------------------------------------------------------------------------------
// The piece, in metres: x along the clip, y toward the crown, z away from the head

const mm = 0.001
function buttonDisc(): BufferGeometry {
  const face = new Shape().absarc(0, 0, 8.4 * mm, 0, 2 * Math.PI, false)
  for (const x of [-1, 1])
    for (const y of [-1, 1])
      face.holes.push(new Path().absarc(2.3 * x * mm, 2.3 * y * mm, 1.35 * mm, 0, 2 * Math.PI, true))
  const disc = new ExtrudeGeometry(face, {
    depth: 1.5 * mm,
    bevelThickness: 0.35 * mm,
    bevelSize: 0.35 * mm,
    bevelOffset: -0.35 * mm,
    bevelSegments: 3,
    curveSegments: 40,
  })
  return disc.translate(0, 0, 2.6 * mm)
}
function buttonRim(): BufferGeometry {
  // A rolled rim around the dished centre, closed underneath.
  const profile = [
    [7.6, 2.2],
    [9.6, 2.2],
    [10.5, 2.6],
    [11, 3.4],
    [11, 4.3],
    [10.7, 5.1],
    [10.1, 5.6],
    [9.4, 5.7],
    [8.7, 5.4],
    [8.1, 4.8],
    [7.6, 4.2],
    [7.6, 2.2],
  ].map(([r, h]) => new Vector2(r * mm, h * mm))
  return new LatheGeometry(profile, 72).rotateX(Math.PI / 2)
}
function stitches(): BufferGeometry[] {
  return [-1, 1].map(s => {
    const at = (t: number, z: number) => new Vector3(2.3 * t * mm, 2.3 * t * s * mm, z * mm)
    const lift = s > 0 ? 7.4 : 5.6
    return new TubeGeometry(new QuadraticBezierCurve3(at(-1, 3.4), at(0, lift), at(1, 3.4)), 20, 0.72 * mm, 10)
  })
}
function clipBars(): BufferGeometry[] {
  const bar = (from: number, to: number, half: number, tip: number, z: number, depth: number) => {
    const outline = new Shape()
      .moveTo(from * mm, -half * mm)
      .lineTo(to * mm, -tip * mm)
      .absarc(to * mm, 0, tip * mm, -Math.PI / 2, Math.PI / 2, false)
      .lineTo(from * mm, half * mm)
      .absarc(from * mm, 0, half * mm, Math.PI / 2, (3 * Math.PI) / 2, false)
    return new ExtrudeGeometry(outline, {
      depth: depth * mm,
      bevelThickness: 0.2 * mm,
      bevelSize: 0.2 * mm,
      bevelOffset: -0.2 * mm,
      bevelSegments: 2,
      curveSegments: 12,
    }).translate(0, 0, z * mm)
  }
  // The upper arm carries the button. The lower one holds the lock from inside the hair.
  return [bar(-15, 25, 3.1, 1.7, 1.2, 0.8), bar(-15, 23, 2.6, 1.5, -2.6, 0.7), bar(-17.4, -14.5, 3.1, 3.1, -2.4, 4.2)]
}

let shape: BufferGeometry | undefined
function clipGeometry(): BufferGeometry {
  if (shape) return shape.clone()
  const position: number[] = [],
    normal: number[] = [],
    uv: number[] = []
  const geometry = new BufferGeometry()
  for (const [i, pieces] of [[buttonDisc(), buttonRim()], stitches(), clipBars()].entries()) {
    const start = position.length / 3
    for (const piece of pieces) {
      const smooth = toCreasedNormals(piece, 0.7)
      const {position: p, normal: n} = smooth.attributes
      for (let k = 0; k < p.count; k++) {
        position.push(p.getX(k), p.getY(k), p.getZ(k))
        normal.push(n.getX(k), n.getY(k), n.getZ(k))
        uv.push(p.getX(k), p.getY(k))
      }
      smooth.dispose()
      piece.dispose()
    }
    geometry.addGroup(start, position.length / 3 - start, i)
  }
  geometry.setAttribute('position', new Float32BufferAttribute(position, 3))
  geometry.setAttribute('normal', new Float32BufferAttribute(normal, 3))
  geometry.setAttribute('uv', new Float32BufferAttribute(uv, 2))
  geometry.computeBoundingSphere()
  geometry.computeBoundingBox()
  return (shape = geometry).clone()
}

/** The underside of the button, where it rests on the upper arm of the clip. */
const underside = 2.2 * mm
/** A large button sits on a clip of the usual size: undoes the scale for the metal alone. */
export function sizeClip(geometry: BufferGeometry, scale: number): void {
  const {position} = geometry.attributes,
    from = clipGeometry().attributes.position,
    {start, count} = geometry.groups[clipParts.indexOf('clip')],
    share = 1 / Math.max(1, scale)
  for (let i = start; i < start + count; i++)
    position.setXYZ(i, from.getX(i) * share, from.getY(i) * share, underside + (from.getZ(i) - underside) * share)
  position.needsUpdate = true
  geometry.computeBoundingSphere()
  geometry.computeBoundingBox()
}

// ---------------------------------------------------------------------------------------------
// The seat, in the portrait's frame

/** Triangles in the portrait's frame, or in the frame `matrix` takes there. */
export interface HeadSurface {
  positions: ArrayLike<number>
  index: ArrayLike<number>
  matrix?: Matrix4 | undefined
}
/** The strands as polylines of `points` points each, in the portrait's frame. */
export interface HeadStrands {
  out: ArrayLike<number>
  points: number
}
export interface HeadSupport {
  scalp: HeadSurface
  strands?: HeadStrands | null | undefined
  /** The moulded bun and crop. */
  hair?: readonly HeadSurface[] | undefined
}

const center = new Vector3(0, 1.61, 0.01)
/** Directions away from the skull whose surface decides the seat; the first is the clip's own. */
const spread = 0.011

/** The outermost crossing of each ray from the centre of the skull. */
function castOut({positions: p, index, matrix}: HeadSurface, rays: readonly Vector3[], depths: number[]): void {
  const a = new Vector3(),
    b = new Vector3(),
    c = new Vector3(),
    n = new Vector3(),
    q = new Vector3()
  const read = (v: Vector3, i: number) => {
    v.fromArray(p as number[], 3 * i)
    if (matrix) v.applyMatrix4(matrix)
    return v.sub(center)
  }
  for (let i = 0; i < index.length; i += 3) {
    // The head ends 16 cm from its centre. Everything else is the rest of the body.
    if (read(a, index[i]).lengthSq() > 0.05) continue
    read(b, index[i + 1]).sub(a)
    read(c, index[i + 2]).sub(a)
    n.crossVectors(b, c)
    const plane = n.dot(a),
      area = n.lengthSq()
    if (area < 1e-18) continue
    for (const [k, ray] of rays.entries()) {
      const slope = n.dot(ray)
      if (Math.abs(slope) < 1e-14) continue
      const t = plane / slope
      if (!(t > depths[k]) || t > 0.3) continue
      q.copy(ray).multiplyScalar(t).sub(a)
      const v = n.dot(b.clone().cross(q)) / area,
        u = n.dot(q.clone().cross(c)) / area
      if (u >= -1e-6 && v >= -1e-6 && u + v <= 1 + 1e-6) depths[k] = t
    }
  }
}

/**
 * The height of the hair along each ray: the strands that cross a small disc around it, less the
 * loose ones on top. Null where there are too few to hold a clip.
 */
function strandDepths({out, points}: HeadStrands, rays: readonly Vector3[], radius: number): (number | null)[] {
  const found: number[][] = rays.map(() => [])
  const stride = 3 * points
  for (let s = 0; s + stride <= out.length; s += stride) {
    for (const [k, ray] of rays.entries()) {
      let top = 0
      let ax = out[s] - center.x,
        ay = out[s + 1] - center.y,
        az = out[s + 2] - center.z
      let along = ax * ray.x + ay * ray.y + az * ray.z
      for (let i = s + 3; i < s + stride; i += 3) {
        const bx = out[i] - center.x,
          by = out[i + 1] - center.y,
          bz = out[i + 2] - center.z
        const next = bx * ray.x + by * ray.y + bz * ray.z
        if (along > 0.02 || next > 0.02) {
          // Clip the segment against the cylinder around the ray.
          const rx = ax - along * ray.x,
            ry = ay - along * ray.y,
            rz = az - along * ray.z
          const dx = bx - next * ray.x - rx,
            dy = by - next * ray.y - ry,
            dz = bz - next * ray.z - rz
          const A = dx * dx + dy * dy + dz * dz,
            B = rx * dx + ry * dy + rz * dz,
            C = rx * rx + ry * ry + rz * rz - radius * radius
          const root = B * B - A * C
          if (A > 1e-14 && root > 0) {
            const from = Math.max(0, (-B - Math.sqrt(root)) / A),
              to = Math.min(1, (-B + Math.sqrt(root)) / A)
            if (from <= to) top = Math.max(top, along + (next - along) * from, along + (next - along) * to)
          } else if (A <= 1e-14 && C < 0) top = Math.max(top, along, next)
        }
        ax = bx
        ay = by
        az = bz
        along = next
      }
      if (top > 0.02) found[k].push(top)
    }
  }
  return found.map(depths => {
    if (depths.length < 6) return null
    depths.sort((a, b) => b - a)
    return depths[Math.min(depths.length - 1, Math.max(2, Math.round(depths.length * 0.03)))]
  })
}

/** The clip's frame on the head: a rigid transform with the clip's size, in the portrait's frame. */
export function seatClip(fit: ClipFit, side: string, support: HeadSupport): Matrix4 {
  const sign = side === 'right' ? -1 : 1,
    scale = fit.scale / 100
  const angle = (fit.around * Math.PI) / 180,
    rise = ((fit.height - 8) * Math.PI) / 180
  const out = new Vector3(sign * Math.sin(angle) * Math.cos(rise), Math.sin(rise), Math.cos(angle) * Math.cos(rise))
  const up = new Vector3(0, 1, 0).addScaledVector(out, -out.y)
  // At the very crown "up" runs back over the head.
  if (up.lengthSq() < 0.01) up.set(0, 0, -1).addScaledVector(out, out.z)
  up.normalize()
  const across = new Vector3().crossVectors(up, out)
  const step = (spread * Math.max(0.6, scale)) / 0.1
  const rays = [
    out,
    ...[
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ].map(([x, y]) =>
      out
        .clone()
        .addScaledVector(across, x * step)
        .addScaledVector(up, y * step)
        .normalize(),
    ),
  ]
  const skin = rays.map(() => 0)
  castOut(support.scalp, rays, skin)
  const moulded = skin.slice()
  for (const surface of support.hair ?? []) castOut(surface, rays, moulded)
  const strands = support.strands ? strandDepths(support.strands, rays, 0.007 * Math.max(0.6, scale)) : []
  const base = skin[0] || 0.1
  const depths = rays.map((_, i) => Math.max(skin[i] || base, moulded[i], strands[i] ?? 0))
  const at = rays.map((ray, i) => ray.clone().multiplyScalar(depths[i]))
  const normal = at[1].clone().sub(at[2]).cross(at[3].clone().sub(at[4])).normalize()
  if (normal.dot(out) < 0) normal.negate()
  // Follow the hair, but keep facing outward where a lock or an ear ends under the clip.
  const lean = normal.angleTo(out),
    most = 0.5
  if (!(lean <= most)) normal.lerpVectors(out, normal, lean ? most / lean : 0).normalize()
  // Rest on the highest of the samples under the button, not inside it.
  const plane = Math.max(...at.slice(1).map(p => p.dot(normal)), at[0].dot(normal))
  const lift = at[0].dot(normal) + Math.min(0.004 * scale, plane - at[0].dot(normal))
  const place = out.clone().multiplyScalar(lift / out.dot(normal))
  // The metal keeps its size and its depth in the hair; only the button grows away from it.
  place.addScaledVector(normal, fit.offset * mm - underside * Math.max(0, scale - 1)).add(center)
  const y = up.addScaledVector(normal, -up.dot(normal)).normalize()
  // The clip opens toward the face and points back; equal settings mirror on the other side.
  const x = new Vector3().crossVectors(y, normal)
  const roll = (sign * fit.turn * Math.PI) / 180 + (sign > 0 ? 0 : Math.PI)
  x.applyAxisAngle(normal, roll)
  y.crossVectors(normal, x)
  return new Matrix4()
    .makeBasis(x, y, normal)
    .scale(new Vector3(scale, scale, scale))
    .setPosition(place)
}

// ---------------------------------------------------------------------------------------------
// The wardrobe layer

/** What the clip needs of the drawn head after a frame. `matrix` takes the portrait's frame to the figure's. */
export interface DrawnHead extends Omit<HeadSupport, 'scalp'> {
  matrix: Matrix4
  /** The body in the figure's frame, as drawn. */
  body: Omit<HeadSurface, 'matrix'>
  /** Changes when another body is fitted. */
  rest: unknown
}

export function createHairClip() {
  const group = new Group()
  const metal = createMetal({color: '#ffffff', metalness: 1, roughness: 0.3} as MetalFinish)
  const plastic = () => new MeshPhysicalMaterial({clearcoat: 0.7, clearcoatRoughness: 0.16})
  const materials: MeshStandardMaterial[] = [plastic(), new MeshPhysicalMaterial(), metal]
  for (const [i, name] of clipParts.entries()) materials[i].name = name
  const mesh = new Mesh(clipGeometry(), materials)
  mesh.castShadow = mesh.receiveShadow = true
  mesh.matrixAutoUpdate = false
  mesh.visible = false
  mesh.userData.jewelryJoint = 'head'
  group.add(mesh)
  let item: GarmentItem | undefined
  const seat = new Matrix4()
  let seated: unknown[] | undefined
  function update(_frame: unknown, next: GarmentItem) {
    item = next
    mesh.name = item.name
    for (const [i, name] of clipParts.entries()) {
      const {color, metalness, roughness, opacity} = item.regions[name].material
      const material = materials[i]
      if (name === 'clip') updateMetal(material, {color, metalness, roughness} as MetalFinish)
      else {
        material.color.set(color!)
        material.metalness = (metalness as number | undefined) ?? 0
        material.roughness = (roughness as number | undefined) ?? 0.5
      }
      const clear = ((opacity as number | undefined) ?? 1) < 1
      if (material.transparent !== clear) material.needsUpdate = true
      material.transparent = clear
      material.opacity = (opacity as number | undefined) ?? 1
    }
  }
  /** Seats the clip on the drawn head. Only new hair, a new body or a new fit measures the surface again. */
  function place(head: DrawnHead) {
    if (!item) return
    const key = [
      head.strands?.out,
      head.hair?.[0]?.positions,
      head.rest,
      item.side,
      JSON.stringify(item.regions.whole.fit),
    ]
    if (!seated || key.some((value, i) => value !== seated![i])) {
      const scalp = {...head.body, matrix: head.matrix.clone().invert()}
      const fit = item.regions.whole.fit as ClipFit
      sizeClip(mesh.geometry, fit.scale / 100)
      seat.copy(seatClip(fit, item.side!, {...head, scalp}))
      seated = key
    }
    mesh.matrix.multiplyMatrices(head.matrix, seat)
    mesh.matrixWorldNeedsUpdate = true
    mesh.visible = true
  }
  return {
    group,
    update,
    place,
    pick({object, face}: Intersection) {
      if (object === mesh && face) return {region: clipParts[face.materialIndex] ?? 'whole', index: face.a}
    },
    // The seat waits for the committed body: a drag must not bend a rigid piece.
    previewSurface() {},
    reset() {},
    dispose() {
      mesh.removeFromParent()
      mesh.geometry.dispose()
      for (const material of materials) material.dispose()
    },
  }
}
