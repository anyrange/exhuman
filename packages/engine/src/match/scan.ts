// Fits the head to the mesh of a head, such as a scan or what a picture-to-3D model made: finds its face as in a
// picture, lays the mesh on the character by that, and pulls the skin onto it. Only distances to the mesh decide
// whether the result is better.
import {InvalidInput} from '@exhuman/contracts'
import * as T from 'three'
import {CENTER, MeshBVH} from 'three-mesh-bvh'
import {character, round} from '../commands/controls.ts'
import {likenessSize, packLikeness, unpackLikeness} from '../head/likeness.ts'
import type {EngineApi} from '../host/page-api.ts'
import {normals} from '../math/mesh.ts'
import {readLocalGLB} from '../wardrobe/import.ts'
import type {FacePoint} from './body.ts'
import {pointOn} from './face.ts'
import {FEATURES, type Face} from './face-points.ts'
import {findFace} from './landmarks.ts'
import {basisOf, middleOf, type LikenessNote} from './likeness.ts'
import {closeUp} from './portrait.ts'
import {nearestTriangles, project} from './project.ts'
import {sculptStep, type Loose, type SurfacePull} from './sculpt.ts'
import {attach, canvasOf, HEAD_VERTICES, headTriangles, solved} from './stage.ts'

export interface MeshInput {
  readonly name: string
  readonly base64: string
  readonly source?: {readonly picture: string; readonly sha256: string}
}
export const isMesh = ({name}: {readonly name: string}) => /\.(glb|obj)(@.*)?$/i.test(name)

type Point3 = readonly [number, number, number]
export type Matching = readonly [from: Point3, to: Point3, weight: number]

/** Size, turn and place that lay the first points over the second. */
export interface Placing {
  readonly scale: number
  readonly turn: T.Quaternion
  readonly move: T.Vector3
}

/** The best placing for pairs of points (Horn's quaternions). */
export function placeOver(pairs: ReadonlyArray<Matching>): Placing {
  const total = pairs.reduce((sum, [, , w]) => sum + w, 0)
  const mean = (side: 0 | 1) =>
    [0, 1, 2].map(k => pairs.reduce((sum, pair) => sum + pair[2] * pair[side][k]!, 0) / total) as [
      number,
      number,
      number,
    ]
  const [a, b] = [mean(0), mean(1)]
  const m = Array.from({length: 9}, () => 0)
  let spread = 0
  for (const [p, q, w] of pairs)
    for (let i = 0; i < 3; i++) {
      spread += w * (p[i]! - a[i]!) ** 2
      for (let j = 0; j < 3; j++) m[3 * i + j]! += w * (p[i]! - a[i]!) * (q[j]! - b[j]!)
    }
  const [xx, xy, xz, yx, yy, yz, zx, zy, zz] = m as [
    number,
    number,
    number,
    number,
    number,
    number,
    number,
    number,
    number,
  ]
  // The turn is the main direction of this matrix; it is moved up so that the largest value is also the farthest.
  const n = [
    [xx + yy + zz, yz - zy, zx - xz, xy - yx],
    [yz - zy, xx - yy - zz, xy + yx, zx + xz],
    [zx - xz, xy + yx, yy - xx - zz, yz + zy],
    [xy - yx, zx + xz, yz + zy, zz - xx - yy],
  ]
  const lift = Math.max(...n.map(row => row.reduce((sum, v) => sum + Math.abs(v), 0)))
  let q = [1, 0.01, 0.02, 0.03]
  for (let step = 0; step < 400; step++) {
    const next = n.map((row, i) => row.reduce((sum, v, j) => sum + v * q[j]!, lift * q[i]!)),
      long = Math.hypot(...next) || 1
    q = next.map(v => v / long)
  }
  const turn = new T.Quaternion(q[1], q[2], q[3], q[0]).normalize()
  let along = 0
  const v = new T.Vector3()
  for (const [p, to, w] of pairs) {
    v.set(p[0] - a[0], p[1] - a[1], p[2] - a[2]).applyQuaternion(turn)
    along += w * (v.x * (to[0] - b[0]) + v.y * (to[1] - b[1]) + v.z * (to[2] - b[2]))
  }
  const scale = along / spread
  return {scale, turn, move: new T.Vector3(...b).sub(new T.Vector3(...a).applyQuaternion(turn).multiplyScalar(scale))}
}

const bytesOf = (base64: string) => Uint8Array.from(atob(base64), c => c.charCodeAt(0))

async function readMesh({name, base64}: MeshInput): Promise<T.Object3D> {
  const bytes = bytesOf(base64)
  try {
    if (/\.glb/i.test(name)) return await readLocalGLB(bytes)
    const {OBJLoader} = await import('three/addons/loaders/OBJLoader.js')
    return new OBJLoader().parse(new TextDecoder().decode(bytes))
  } catch (error) {
    throw new InvalidInput({
      reason: `Cannot read the mesh ${name}: ${error instanceof Error ? error.message : String(error)}`,
      hint: 'Give a .glb with everything inside, or an .obj.',
    })
  }
}

/** All triangles of the object, with corners at the same place joined. */
export function joined(object: T.Object3D): {positions: Float32Array; triangles: Uint32Array} {
  const positions: number[] = [],
    triangles: number[] = [],
    known = new Map<string, number>(),
    v = new T.Vector3()
  object.updateMatrixWorld(true)
  const box = new T.Box3().setFromObject(object),
    grid = 1e5 / (box.getSize(v).length() || 1)
  object.traverse(node => {
    if (!(node instanceof T.Mesh)) return
    const geometry = node.geometry as T.BufferGeometry,
      at = geometry.getAttribute('position')
    if (!at) return
    const ids = Array.from({length: at.count}, (_, i) => {
      v.fromBufferAttribute(at, i).applyMatrix4(node.matrixWorld)
      const key = `${Math.round(v.x * grid)},${Math.round(v.y * grid)},${Math.round(v.z * grid)}`
      let id = known.get(key)
      if (id === undefined) {
        id = positions.length / 3
        known.set(key, id)
        positions.push(v.x, v.y, v.z)
      }
      return id
    })
    const count = geometry.index?.count ?? at.count
    for (let k = 0; k + 2 < count; k += 3) {
      const [a, b, c] = [0, 1, 2].map(j => ids[geometry.index?.getX(k + j) ?? k + j]!) as [number, number, number]
      if (a !== b && b !== c && a !== c) triangles.push(a, b, c)
    }
  })
  return {positions: Float32Array.from(positions), triangles: Uint32Array.from(triangles)}
}

/** The nearest places of a surface; places on an open edge do not count, there the surface just stops. */
export function surfaceOf({positions, triangles}: {positions: Float32Array; triangles: Uint32Array}) {
  const uses = new Map<string, number>()
  const edge = (t: number, k: number) => {
    const [a, b] = [triangles[t + k]!, triangles[t + ((k + 1) % 3)]!]
    return a < b ? `${a},${b}` : `${b},${a}`
  }
  for (let t = 0; t < triangles.length; t += 3)
    for (let k = 0; k < 3; k++) uses.set(edge(t, k), (uses.get(edge(t, k)) ?? 0) + 1)
  const open = new Uint8Array(triangles.length / 3)
  for (let t = 0; t < triangles.length; t += 3)
    for (let k = 0; k < 3; k++) if (uses.get(edge(t, k)) === 1) open[t / 3] = 1
  const geometry = new T.BufferGeometry()
  geometry.setAttribute('position', new T.BufferAttribute(positions, 3))
  geometry.setIndex(new T.BufferAttribute(triangles, 1))
  const tree = new MeshBVH(geometry, {strategy: CENTER, indirect: true}),
    hit = {point: new T.Vector3(), distance: 0, faceIndex: 0},
    corners = [new T.Vector3(), new T.Vector3(), new T.Vector3()] as const,
    normal = new T.Vector3()
  const normalOf = (face: number) => {
    corners.forEach((c, k) => c.fromArray(positions, 3 * triangles[3 * face + k]!))
    return T.Triangle.getNormal(...corners, normal)
  }
  return {
    nearest(from: T.Vector3, within: number) {
      const found = tree.closestPointToPoint(from, hit, 0, within)
      if (!found) return null
      return {
        point: hit.point,
        distance: hit.distance,
        normal: normalOf(hit.faceIndex),
        open: open[hit.faceIndex] === 1,
      }
    },
    along(ray: T.Ray) {
      const found = tree.raycastFirst(ray, T.DoubleSide)
      return found?.point ?? null
    },
  }
}
type Surface = ReturnType<typeof surfaceOf>

const SHOT = 800
/** A camera for a small part of the scan, and the pictures it takes. */
function studio(object: T.Object3D) {
  const canvas = document.createElement('canvas'),
    renderer = new T.WebGLRenderer({canvas, antialias: true, preserveDrawingBuffer: true})
  renderer.setSize(SHOT, SHOT, false)
  renderer.setClearColor('#c8c8c8')
  const scene = new T.Scene(),
    sun = new T.DirectionalLight('#ffffff', 1.6),
    camera = new T.PerspectiveCamera()
  const clay = new T.MeshStandardMaterial({color: '#c99c86', roughness: 0.85, side: T.DoubleSide})
  object.traverse(node => {
    if (!(node instanceof T.Mesh)) return
    if (!node.geometry.getAttribute('normal')) node.geometry.computeVertexNormals()
    const own = [node.material].flat() as T.MeshStandardMaterial[]
    // Without a picture on it the finder sees shapes best on skin that is all alike.
    if (!own.some(m => m?.map) && !node.geometry.getAttribute('color')) node.material = clay
  })
  scene.add(object, new T.HemisphereLight('#ffffff', '#b0a8a0', 2.1), sun)
  return {
    camera,
    /** Looks at `target` from `azimuth` degrees; `size` is how much of the scan fills the picture. */
    look(target: T.Vector3, azimuth: number, size: number): HTMLCanvasElement {
      const a = (azimuth * Math.PI) / 180,
        far = 4.2 * size
      camera.fov = 2 * Math.atan(0.5 / 4.2) * (180 / Math.PI)
      camera.near = far / 100
      camera.far = 10 * far
      camera.position.set(target.x + far * Math.sin(a), target.y, target.z + far * Math.cos(a))
      camera.lookAt(target)
      camera.updateProjectionMatrix()
      camera.updateMatrixWorld()
      sun.position.copy(camera.position).add(new T.Vector3(0.15 * far, 0.5 * far, 0))
      sun.target.position.copy(target)
      sun.target.updateMatrixWorld()
      renderer.render(scene, camera)
      const copy = canvasOf(SHOT, SHOT)
      copy.g.drawImage(canvas, 0, 0)
      return copy.canvas
    },
    ray([x, y]: readonly [number, number]): T.Ray {
      const caster = new T.Raycaster()
      caster.setFromCamera(new T.Vector2((2 * x) / SHOT - 1, 1 - (2 * y) / SHOT), camera)
      return caster.ray
    },
    close() {
      clay.dispose()
      renderer.dispose()
      renderer.forceContextLoss()
    },
  }
}

const wholePicture = {left: 0, top: 0, right: SHOT, bottom: SHOT}
/** Marks that lie on the skin itself, not on an outline that moves with the view. */
const MARKS = [
  ...FEATURES.eyes,
  ...FEATURES.mouth,
  ...FEATURES.brows,
  1,
  2,
  4,
  5,
  6,
  168,
  195,
  197,
  98,
  327,
  199,
  200,
  175,
  18,
  9,
  8,
  151,
  50,
  280,
  205,
  425,
]
const EYE_WIDTH = 0.089

interface Found {
  readonly face: Face
  readonly up: number
  readonly azimuth: number
  readonly target: T.Vector3
  readonly size: number
  readonly score: number
}

/** Looks at the scan from all sides, the way up that most files have first. */
async function findSide(holder: T.Object3D, place: ReturnType<typeof studio>): Promise<Found | null> {
  let best: Found | null = null
  // Most files have Y up, some Z.
  for (const up of [0, -Math.PI / 2]) {
    holder.rotation.x = up
    holder.updateMatrixWorld(true)
    const surface = surfaceOf(joined(holder)),
      box = new T.Box3().setFromObject(holder),
      size = box.getSize(new T.Vector3()),
      middle = box.getCenter(new T.Vector3())
    // A whole person: the head is the top of it.
    const tall = size.y > 3 * Math.min(size.x, size.z)
    const frames = [
      {target: middle, size: 1.1 * Math.max(size.x, size.y, size.z)},
      ...(tall
        ? [0.17, 0.25].map(share => ({
            target: new T.Vector3(middle.x, box.max.y - 0.5 * share * size.y, middle.z),
            size: 1.15 * share * size.y,
          }))
        : []),
    ]
    for (const frame of frames)
      for (const azimuth of [0, 90, 180, 270, 45, 135, 225, 315]) {
        const face = await findFace(place.look(frame.target, azimuth, frame.size), wholePicture)
        if (!face || Math.abs(face.turn) > 40) continue
        const at = (i: number) => surface.along(place.ray(face.points[i]!))?.clone()
        const [nose, right, left] = [at(4), at(33), at(263)]
        if (!nose || !right || !left) continue
        // The finder also sees faces in the back of a head: there no nose stands out.
        const wide = right.distanceTo(left),
          view = place.camera.getWorldDirection(new T.Vector3()).negate(),
          out = nose.clone().sub(right.clone().add(left).multiplyScalar(0.5)).dot(view) / wide
        if (out < 0.1 || out > 1) continue
        const score = 1 - Math.abs(face.turn) / 90
        if (!best || score > best.score)
          best = {face, up, azimuth, target: nose.clone(), size: (0.27 / EYE_WIDTH) * wide, score}
      }
    if (best) break
  }
  return best
}

/** Where the marks of the face lie on the scan, with the scan turned upright to face +Z. */
async function findOnScan(object: T.Object3D): Promise<{surface: Surface; marks: Map<number, Point3>} | null> {
  const holder = new T.Group()
  holder.add(object)
  const place = studio(holder)
  try {
    const best = await findSide(holder, place)
    if (!best) return null
    holder.rotation.x = best.up
    holder.updateMatrixWorld(true)
    const surface = surfaceOf(joined(holder))
    let azimuth = best.azimuth - best.face.turn
    const {target, size} = best
    const marks = new Map<number, Point3>()
    for (let pass = 0; pass < 2; pass++) {
      const face = await findFace(place.look(target, azimuth, size), wholePicture)
      if (!face) return null
      if (pass === 0) {
        azimuth -= face.turn
        continue
      }
      for (const i of MARKS) {
        const p = surface.along(place.ray(face.points[i]!))
        if (p) marks.set(i, [p.x, p.y, p.z])
      }
    }
    return marks.size > 0.7 * MARKS.length ? {surface, marks} : null
  } finally {
    place.close()
  }
}

/** The outer skin of the head above the neck: what a scan can show. */
function outerSkin(h: EngineApi, positions: Float32Array, triangles: Uint32Array): Uint8Array {
  const seen = new Uint8Array(HEAD_VERTICES),
    size = 420,
    target = middleOf(positions)
  for (const elevation of [0, 55])
    for (let azimuth = 0; azimuth < 360; azimuth += 45) {
      const ids = nearestTriangles(
        project(
          positions,
          {azimuth, elevation, target, distance: 1.5},
          {scale: 1200, x: size / 2, y: size / 2},
          undefined,
          HEAD_VERTICES,
        ),
        triangles,
        size,
        size,
      )
      for (const id of ids) if (id >= 0) for (let k = 0; k < 3; k++) seen[triangles[3 * id + k]!] = 1
    }
  const {patches} = character(h).head.regions()
  const neck = regionsOf(patches)
  for (let v = 0; v < seen.length; v++) if (neck[v] === 'neck') seen[v] = 0
  return seen
}

const PLAIN: Readonly<Record<string, string>> = {forheadTop: 'forehead', forhead: 'forehead'}
/** The region that moves each vertex most, both sides under one name. */
function regionsOf(patches: ReturnType<ReturnType<typeof character>['head']['regions']>['patches']): string[] {
  const most = new Float32Array(HEAD_VERTICES),
    out = Array.from({length: HEAD_VERTICES}, () => '')
  for (const p of patches) {
    const plain = p.id.replace(/_[LR]$/, ''),
      name = PLAIN[plain] ?? (plain.startsWith('skull') ? 'skull' : plain)
    p.row.forEach((i, v) => {
      if (i >= 0 && v < HEAD_VERTICES && p.weights[i]! > most[v]!) {
        most[v] = p.weights[i]!
        out[v] = name
      }
    })
  }
  return out
}

/** A scan says more than pictures, so the regions may go further. */
const FAR: Loose = {move: 5, turn: 6, grow: 0.08, mode: 1.4, apart: 0.5, uneven: 3}
/** mm that the skin may be from the mesh to be drawn to it, round by round. */
const REACH = [14, 10, 7, 5, 4, 4]
/** mm: what lies further off is hair or a hole, not the head. */
const COVERED = 12

export async function takeScan(
  h: EngineApi,
  mesh: MeshInput,
  {strength = 100}: {readonly strength?: number | undefined},
): Promise<LikenessNote> {
  const start = h.ctx.snapshot()
  const scan = await findOnScan(await readMesh(mesh))
  if (!scan)
    throw new InvalidInput({
      reason: `No face was found on ${mesh.name}.`,
      hint: 'Give the mesh of a head with eyes, nose and mouth, upright (Y or Z up) and without hair over the face.',
    })
  const {surface, marks} = scan
  const triangles = headTriangles(h),
    now = () => Float32Array.from(solved(h, h.ctx.s).positions.subarray(0, 3 * HEAD_VERTICES))
  await h.edit(
    s => {
      s.look.hair = 'none'
      s.look.light = 'even'
      delete s.look.photoSkin
    },
    {scene: true},
  )
  const {shot, face} = await closeUp(h, {azimuth: 0, elevation: 0, distance: 1.3})
  let positions = now()
  if (!face) {
    await h.restore(start)
    throw new InvalidInput({reason: "The character's own face is hidden.", hint: 'Take off hats, masks and glasses.'})
  }
  const own = attach(shot, face, positions, triangles),
    center = middleOf(positions),
    outer = outerSkin(h, positions, triangles),
    {patches} = character(h).head.regions(),
    regions = regionsOf(patches)
  const pairsOfMarks = (weight: number): Matching[] =>
    [...marks].flatMap(([i, from]) => {
      const at = own[i]
      return at ? [[from, pointOn(positions, at), weight] as const] : []
    })
  let placing = placeOver(pairsOfMarks(1))

  /** For every vertex that shows, the nearest place of the scan. */
  const meet = (
    within: number,
    each: (v: number, to: T.Vector3, normal: T.Vector3, off: number) => void,
    stride = 1,
  ) => {
    const around = normals(positions, triangles),
      back = placing.turn.clone().invert(),
      p = new T.Vector3(),
      n = new T.Vector3(),
      to = new T.Vector3()
    for (let v = 0; v < HEAD_VERTICES; v += stride) {
      if (!outer[v]) continue
      p.fromArray(positions, 3 * v)
        .sub(placing.move)
        .applyQuaternion(back)
        .divideScalar(placing.scale)
      const hit = surface.nearest(p, within / 1000 / placing.scale)
      if (!hit || hit.open) continue
      n.copy(hit.normal).applyQuaternion(placing.turn)
      // Files disagree about which way triangles face, so only the line counts.
      const same = n.x * around[3 * v]! + n.y * around[3 * v + 1]! + n.z * around[3 * v + 2]!
      if (Math.abs(same) < 0.6) continue
      to.copy(hit.point).multiplyScalar(placing.scale).applyQuaternion(placing.turn).add(placing.move)
      each(v, to, n, hit.distance * placing.scale * 1000)
    }
  }
  /** Lays the scan on the head as it is now. */
  const settle = (within: number) => {
    for (let k = 0; k < 6; k++) {
      const pairs: Matching[] = [],
        back = placing.turn.clone().invert(),
        q = new T.Vector3()
      meet(
        within,
        (v, to) => {
          q.copy(to).sub(placing.move).applyQuaternion(back).divideScalar(placing.scale)
          pairs.push([[q.x, q.y, q.z], [positions[3 * v]!, positions[3 * v + 1]!, positions[3 * v + 2]!], 1])
        },
        7,
      )
      if (pairs.length < 200) return
      placing = placeOver([...pairs, ...pairsOfMarks((0.6 * pairs.length) / marks.size)])
    }
  }
  const measure = () => {
    const sums = new Map<string, [sum: number, count: number]>()
    meet(COVERED, (v, _to, _normal, off) => {
      const sum = sums.get(regions[v]!) ?? [0, 0]
      sums.set(regions[v]!, [sum[0] + off, sum[1] + 1])
    })
    const sizes = new Map<string, number>()
    for (let v = 0; v < HEAD_VERTICES; v++) if (outer[v]) sizes.set(regions[v]!, (sizes.get(regions[v]!) ?? 0) + 1)
    // A region that the scan hardly has is not measured.
    const shown = [...sums].filter(([name, [, count]]) => count > 0.5 * sizes.get(name)!)
    const all = shown.reduce((s, [, [sum, count]]) => [s[0]! + sum, s[1]! + count], [0, 0])
    return {
      mean: all[1] ? all[0]! / all[1]! : Infinity,
      off: Object.fromEntries(shown.map(([name, [sum, count]]) => [name, sum / count])),
    }
  }

  settle(REACH[0]!)
  const before = measure()
  const likeness = () => {
    const kept = h.ctx.s.head.likeness
    return kept
      ? unpackLikeness(kept.data, patches).map(v => (v * kept.strength) / 100)
      : new Float64Array(likenessSize(patches))
  }
  let best: {after: typeof before; data: string} | null = null
  for (const [round, reach] of REACH.entries()) {
    const pulls: SurfacePull[] = []
    // A sample of the skin; neighbours say nearly the same.
    meet(
      reach,
      (v, to, n) => {
        pulls.push({
          at: {vertices: [v, v, v], weights: [1, 0, 0]},
          to: [to.x, to.y, to.z],
          along: [[n.x, n.y, n.z, 1000 / 0.8]],
        })
      },
      4,
    )
    // The marks keep lids and lips from sliding along the surface.
    const hold = 1000 / (round < 2 ? 1.5 : 2.5),
      q = new T.Vector3()
    for (const [i, from] of marks) {
      const at: FacePoint | null | undefined = own[i]
      if (!at) continue
      q.set(...from)
        .multiplyScalar(placing.scale)
        .applyQuaternion(placing.turn)
        .add(placing.move)
      pulls.push({
        at,
        to: [q.x, q.y, q.z],
        along: [
          [1, 0, 0, hold],
          [0, 1, 0, hold],
          [0, 0, 1, hold],
        ],
      })
    }
    const step = sculptStep(
      {...character(h).head.regions(h.ctx.s.head), positions, basis: basisOf(h), center},
      [],
      likeness(),
      FAR,
      pulls,
    )
    if (!step) break
    const data = packLikeness(step.likeness, patches)
    await h.edit(s => {
      s.head.likeness = {version: 1, data, strength: 100, from: []}
    })
    positions = now()
    settle(REACH[round + 1] ?? reach)
    const after = measure()
    if (after.mean < (best?.after ?? before).mean) best = {after, data}
  }
  await h.restore(start)
  if (!best || best.after.mean > 0.95 * before.mean)
    throw new InvalidInput({
      reason: `The head does not get closer to ${mesh.name} (${before.mean.toFixed(1)} mm off), so it stays as it was.`,
      hint: 'Use the mesh of a bald head with a neutral face, without glasses, hat or stand.',
    })
  const {data, after} = best,
    from = mesh.source ? [{picture: mesh.source.picture, sha256: mesh.source.sha256}] : []
  await h.edit(s => {
    s.head.likeness = {version: 1, data, strength, from}
  })
  const off = Object.fromEntries(
    Object.entries(after.off).map(([name, v]): [string, [number, number]] => [
      name,
      [round2(before.off[name] ?? v), round2(v)],
    ]),
  )
  return {from: from.map(f => f.picture), strength, off: {scan: off}}
}
const round2 = (v: number) => round(v, 2)
