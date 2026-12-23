// What the fit needs from the engine: the solved mesh for any state, and small renders of the character.
import type {EngineApi} from '../host/page-api.ts'
import {character} from '../commands/controls.ts'
import type {EpicFrame} from '../types/frame.ts'
import type {EditorState, Vec3} from '../types/state.ts'
import {PARTS, type FacePoint} from './body.ts'
import {SKIN_POINTS, type Face} from './face-points.ts'
import type {Mask} from './mask.ts'
import type {Pixels} from './picture.ts'
import {cameraPosition, nearestTriangles, project, type Orbit, type Placement} from './project.ts'

/** Vertices of the head come first in the body mesh. */
export const HEAD_VERTICES = 24_049

export interface Shot {
  readonly canvas: HTMLCanvasElement
  readonly pixels: Pixels
  readonly mask: Mask
  readonly orbit: Orbit
  readonly placement: Placement
}

export const canvasOf = (width: number, height: number) => {
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(width))
  canvas.height = Math.max(1, Math.round(height))
  const g = canvas.getContext('2d', {willReadFrequently: true})
  if (!g) throw Error('The page has no 2D canvas.')
  g.imageSmoothingQuality = 'high'
  return {canvas, g}
}

export async function decode(bytes: Uint8Array<ArrayBuffer>): Promise<ImageBitmap> {
  return createImageBitmap(new Blob([bytes]))
}

/** The character alone from this camera, with where its picture plane lies. */
export async function shoot(h: EngineApi, orbit: Orbit, width: number, height: number): Promise<Shot> {
  const still = await h.render({
    camera: {position: cameraPosition(orbit), target: orbit.target},
    width,
    height,
    transparent: true,
  })
  const image = await decode(still.bytes)
  const {canvas, g} = canvasOf(image.width, image.height)
  g.drawImage(image, 0, 0)
  const pixels = g.getImageData(0, 0, canvas.width, canvas.height)
  const data = new Uint8Array(canvas.width * canvas.height)
  for (let i = 0; i < data.length; i++) data[i] = pixels.data[4 * i + 3]! > 96 ? 1 : 0
  const {camera} = h.ctx.stage
  if (!('fov' in camera)) throw Error('Match needs a perspective camera; this project uses an orthographic one.')
  const scale = canvas.height / 2 / (Math.tan((camera.fov * Math.PI) / 360) * orbit.distance)
  return {
    canvas,
    pixels,
    mask: {width: canvas.width, height: canvas.height, data},
    orbit,
    placement: {scale, x: canvas.width / 2, y: canvas.height / 2},
  }
}

/** The body for a state that is not shown. The result is only valid until the next solve. */
export const solved = (h: EngineApi, state: EditorState): EpicFrame => h.ctx.fitIdentity(false, state)

const PART_OF: [RegExp, (typeof PARTS)[number]][] = [
  [/^head|^FACIAL|^neck_02/, 'head'],
  [/^neck/, 'neck'],
  [/^(hand|wrist|thumb|index|middle|ring|pinky)/, 'hand'],
  [/^lowerarm/, 'forearm'],
  [/^upperarm/, 'upperArm'],
  [/^(thigh)/, 'thigh'],
  [/^calf/, 'calf'],
  [/^(foot|ball|ankle|bigtoe|indextoe|middletoe|ringtoe|littletoe)/, 'foot'],
]

/** The part of the body that moves each vertex most. */
export function partsOf(h: EngineApi): Uint8Array {
  const {body, model} = character(h)
  const {offsets, jointIds, weights} = model.skin
  const names = body.jointNames ?? []
  const partOfJoint = Uint8Array.from(names, name =>
    PARTS.indexOf(PART_OF.find(([pattern]) => pattern.test(name))?.[1] ?? 'torso'),
  )
  const parts = new Uint8Array(model.positions.length / 3)
  for (let v = 0; v < parts.length; v++) {
    const sums = new Float32Array(PARTS.length)
    for (let k = offsets[v]!; k < offsets[v + 1]!; k++) sums[partOfJoint[jointIds[k]!] ?? 3]! += weights[k]!
    let best = 3
    for (let p = 0; p < sums.length; p++) if (sums[p]! > sums[best]!) best = p
    parts[v] = best
  }
  return parts
}

export function headTriangles(h: EngineApi): Uint32Array {
  const {triangles} = character(h).body,
    out: number[] = []
  for (let t = 0; t < triangles.length; t += 3)
    if (triangles[t]! < HEAD_VERTICES && triangles[t + 1]! < HEAD_VERTICES && triangles[t + 2]! < HEAD_VERTICES)
      out.push(triangles[t]!, triangles[t + 1]!, triangles[t + 2]!)
  return Uint32Array.from(out)
}

/** Below the ears, where the jaw stands out from the neck. */
const JAWLINE = [288, 397, 365, 379, 378, 400, 377, 152, 148, 176, 149, 150, 136, 172, 58]
/** The step in depth, in metres, that ends the jaw. */
const EDGE = 0.006

/**
 * On a smooth render the finder loses the jaw against the neck. There the mesh itself says where the face
 * ends: at the first step in depth on the way out from the mouth.
 */
export function withTrueJaw(shot: Shot, face: Face, positions: Float32Array, triangles: ArrayLike<number>): Face {
  const {width, height} = shot.mask
  const projected = project(positions, shot.orbit, shot.placement)
  const ids = nearestTriangles(projected, triangles, width, height)
  const depth = (x: number, y: number) => {
    const id = ids[Math.floor(y) * width + Math.floor(x)] ?? -1
    if (id < 0) return -Infinity
    let sum = 0
    for (let k = 0; k < 3; k++) sum += projected[3 * triangles[3 * id + k]! + 2]! / 3
    return sum
  }
  const [cx, cy] = face.points[13]!
  const points = [...face.points]
  for (const i of JAWLINE) {
    const [x, y] = points[i]!,
      far = Math.hypot(x - cx, y - cy),
      [ux, uy] = [(x - cx) / far, (y - cy) / far]
    for (let d = 0.75 * far; d < 1.3 * far; d++) {
      const [px, py] = [cx + ux * d, cy + uy * d]
      if (depth(px, py) - depth(px + 3 * ux, py + 3 * uy) < EDGE) continue
      points[i] = [px + ux, py + uy]
      break
    }
  }
  return {...face, points}
}

/** Where the points found in a render lie on the head's surface. */
export function attach(shot: Shot, face: Face, positions: Float32Array, triangles: Uint32Array): (FacePoint | null)[] {
  const {width, height} = shot.mask
  const projected = project(positions, shot.orbit, shot.placement, undefined, HEAD_VERTICES)
  const ids = nearestTriangles(projected, triangles, width, height)
  return face.points.slice(0, SKIN_POINTS).map(([x, y]) => {
    let best = -1,
      nearest = Infinity
    // Points on the contour may fall just beside it.
    for (let dy = -6; dy <= 6; dy++)
      for (let dx = -6; dx <= 6; dx++) {
        const [px, py] = [Math.floor(x) + dx, Math.floor(y) + dy]
        if (px < 0 || py < 0 || px >= width || py >= height) continue
        const id = ids[py * width + px]!
        if (id >= 0 && dx * dx + dy * dy < nearest) {
          nearest = dx * dx + dy * dy
          best = id
        }
      }
    if (best < 0) return null
    const vertices = [triangles[3 * best]!, triangles[3 * best + 1]!, triangles[3 * best + 2]!] as const
    const [a, b, c] = vertices.map(v => [projected[3 * v]!, projected[3 * v + 1]!] as const) as [
      readonly [number, number],
      readonly [number, number],
      readonly [number, number],
    ]
    const area = (b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1])
    if (Math.abs(area) < 1e-9) return {vertices, weights: [1, 0, 0]}
    // Not held to the triangle: a point just outside the contour stays just outside.
    const v = ((x - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (y - a[1])) / area,
      w = ((b[0] - a[0]) * (y - a[1]) - (x - a[0]) * (b[1] - a[1])) / area
    const hold = (value: number) => Math.max(-1.5, Math.min(1.5, value))
    const [bw, cw] = [hold(v), hold(w)]
    return {vertices, weights: [1 - bw - cw, bw, cw]}
  })
}

/** The joints whose turn an outline shows, each with the joint that follows it. */
const LIMBS = [
  ['clavicle', 'upperarm'],
  ['upperarm', 'lowerarm'],
  ['lowerarm', 'hand'],
  ['thigh', 'calf'],
  ['calf', 'foot'],
] as const
export type Limb = (typeof LIMBS)[number][0]

export interface LimbTurn {
  readonly joint: string
  readonly limb: Limb
  /** The change of the joint's angles that turns it by one degree in the picture, counter-clockwise. */
  readonly angles: Vec3
}

/** For each arm and leg joint, how to turn it within the plane a camera at `azimuth` sees. */
export function limbTurns(h: EngineApi, state: EditorState, azimuth: number): LimbTurn[] {
  const {body} = character(h)
  const index = new Map((body.jointNames ?? []).map((name, i) => [name, i]))
  const joints = LIMBS.flatMap(([limb, next]) =>
    ['l', 'r'].map(side => ({limb, joint: `${limb}_${side}`, next: `${next}_${side}`})),
  )
  const bones = (at: EditorState) => {
    const {joints: p} = solved(h, at)
    return new Map(
      joints.map(({joint, next}) => {
        const [a, b] = [3 * index.get(joint)!, 3 * index.get(next)!]
        return [joint, [p[b]! - p[a]!, p[b + 1]! - p[a + 1]!, p[b + 2]! - p[a + 2]!] as Vec3]
      }),
    )
  }
  const base = bones(state)
  const TURN = 8
  // Joints of one chain are turned one after another, those of different limbs together.
  const levels: Limb[][] = [['clavicle', 'thigh'], ['upperarm', 'calf'], ['lowerarm']]
  const effect = new Map<string, Vec3[]>()
  for (const level of levels)
    for (let axis = 0; axis < 3; axis++) {
      const angles = {...state.angles}
      const turned = joints.filter(({limb}) => level.includes(limb))
      for (const {joint} of turned) {
        const own: Vec3 = [...((angles[joint] as Vec3 | undefined) ?? [0, 0, 0])]
        own[axis]! += TURN
        angles[joint] = own
      }
      const now = bones({...state, angles})
      for (const {joint} of turned) {
        const [p, q] = [base.get(joint)!, now.get(joint)!]
        const list = effect.get(joint) ?? []
        list.push([(q[0] - p[0]) / TURN, (q[1] - p[1]) / TURN, (q[2] - p[2]) / TURN])
        effect.set(joint, list)
      }
    }
  const a = (azimuth * Math.PI) / 180
  const forward: Vec3 = [Math.sin(a), 0, Math.cos(a)]
  return joints.map(({joint, limb}) => {
    const bone = base.get(joint)!,
      columns = effect.get(joint)!
    // One degree about the line of sight.
    const rad = Math.PI / 180
    const wanted: Vec3 = [
      rad * (forward[1] * bone[2] - forward[2] * bone[1]),
      rad * (forward[2] * bone[0] - forward[0] * bone[2]),
      rad * (forward[0] * bone[1] - forward[1] * bone[0]),
    ]
    return {joint, limb, angles: smallest(columns, wanted)}
  })
}

/** The smallest mix of three columns that comes to `wanted`. */
function smallest(columns: Vec3[], wanted: Vec3): Vec3 {
  // (JᵀJ + e) x = Jᵀ w, solved by Cramer's rule.
  const dot = (p: Vec3, q: Vec3) => p[0] * q[0] + p[1] * q[1] + p[2] * q[2]
  const m = columns.map(p => columns.map(q => dot(p, q))) as [Vec3, Vec3, Vec3],
    trace = m[0][0] + m[1][1] + m[2][2]
  for (let i = 0; i < 3; i++) m[i]![i]! += 0.004 * trace
  const right = columns.map(p => dot(p, wanted)) as Vec3
  const det = (c: [Vec3, Vec3, Vec3]) =>
    c[0][0] * (c[1][1] * c[2][2] - c[1][2] * c[2][1]) -
    c[0][1] * (c[1][0] * c[2][2] - c[1][2] * c[2][0]) +
    c[0][2] * (c[1][0] * c[2][1] - c[1][1] * c[2][0])
  const whole = det(m)
  return [0, 1, 2].map(
    k => det(m.map((row, i) => row.map((v, j) => (j === k ? right[i]! : v))) as [Vec3, Vec3, Vec3]) / whole,
  ) as Vec3
}

const PLAIN: Readonly<Record<string, string>> = {forheadTop: 'forehead', forhead: 'forehead'}
/** The region that moves each vertex most, both sides under one name. */
export function regionsOf(patches: ReturnType<ReturnType<typeof character>['head']['regions']>['patches']): string[] {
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
