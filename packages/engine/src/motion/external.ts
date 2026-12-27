// Clips from other programs. `readMotion` reads a .glb or .fbx once and keeps the rest pose and the samples
// of the joints we know; `importedClip` plays them on any fitted body, so a project needs no other file.
import {
  AnimationMixer,
  Euler,
  LoadingManager,
  LoopOnce,
  Quaternion,
  Vector3,
  type AnimationClip,
  type Matrix4,
  type Mesh,
  type Object3D,
  type SkinnedMesh,
} from 'three'
import {MAX_CLIP_SECONDS, type ImportedClip} from '@exhuman/contracts'
import {deflateSync, inflateSync} from 'fflate'
import {createPoser} from '../posing/index.ts'
import type {RestShape} from '../types/frame.ts'
import type {ClipBinder, ExternalBody, PlayableClip} from '../types/motion.ts'
import {footPlacer, standing, type Balls} from './foot-place.ts'

export const importedFps = 30
/** Characters that the imported clips of one project may take up: about eight minutes of motion. */
export const motionBudget = 8e6
const normalize = (s: string) =>
  s
    .replace(/^.*[:|]/, '')
    .replace(/^mixamorig\d*_?/i, '')
    .replace(/[^a-z0-9]/gi, '')
    .toLowerCase()

/** Our joints, by their names in a SOMA skeleton. */
const names: Record<string, string> = {
  pelvis: 'Hips',
  spine_01: 'Spine1',
  spine_03: 'Spine2',
  spine_05: 'Chest',
  neck_01: 'Neck1',
  neck_02: 'Neck2',
  head: 'Head',
}
const limbs = {
  clavicle: 'Shoulder',
  upperarm: 'Arm',
  lowerarm: 'ForeArm',
  hand: 'Hand',
  thigh: 'Leg',
  calf: 'Shin',
  foot: 'Foot',
  ball: 'ToeBase',
}
for (const [side, s] of [
  ['Left', 'l'],
  ['Right', 'r'],
]) {
  for (const [target, source] of Object.entries(limbs)) names[target + '_' + s] = side + source
  for (const digit of ['Thumb', 'Index', 'Middle', 'Ring', 'Pinky']) {
    for (let j = 1; j <= 3; j++)
      names[digit.toLowerCase() + '_0' + j + '_' + s] = side + 'Hand' + digit + (j + (digit === 'Thumb' ? 0 : 1))
    if (digit !== 'Thumb') names[digit.toLowerCase() + '_metacarpal_' + s] = side + 'Hand' + digit + '1'
  }
}
/** The same joint in a Mixamo skeleton, or none. */
function mixamoName(joint: string, soma: string): string | undefined {
  if (joint.includes('metacarpal') || soma === 'Neck2') return undefined
  const spine: Record<string, string> = {Spine1: 'Spine', Spine2: 'Spine1', Chest: 'Spine2', Neck1: 'Neck'}
  if (spine[soma]) return spine[soma]
  if (soma.endsWith('Leg')) return soma.replace('Leg', 'UpLeg')
  if (soma.endsWith('Shin')) return soma.replace('Shin', 'Leg')
  return soma.replace(/(Index|Pinky|Middle|Ring)(\d)$/, (_, finger: string, n: string) => finger + (Number(n) - 1))
}
const needed = ['pelvis', 'thigh_l', 'thigh_r', 'calf_l', 'calf_r', 'foot_l', 'foot_r', 'head']
/** Joints whose path counts, not only their turn. */
const paths = ['pelvis', 'ball_l', 'ball_r'] as const

export interface ReadOptions {
  /** Which animation of the file, by name. Without it the first one that moves joints. */
  take?: string | undefined
  /** Seconds. */
  from?: number | undefined
  to?: number | undefined
  /** Keep the hips over one spot, on average. */
  inPlace?: boolean | undefined
}

async function open(bytes: ArrayBuffer, file: string): Promise<{root: Object3D; animations: AnimationClip[]}> {
  const manager = new LoadingManager()
  manager.setURLModifier(url => {
    if (/^(blob:|data:)/.test(url)) return url
    throw Error('it refers to other files')
  })
  if (/\.fbx$/i.test(file)) {
    const {FBXLoader} = await import('three/addons/loaders/FBXLoader.js')
    const root = new FBXLoader(manager).parse(bytes, '')
    return {root, animations: root.animations}
  }
  const {GLTFLoader} = await import('three/addons/loaders/GLTFLoader.js')
  const {scene, animations} = await new GLTFLoader(manager).parseAsync(bytes, '')
  return {root: scene, animations}
}

const moves = (clip: AnimationClip) =>
  clip.duration > 0 && Number.isFinite(clip.duration) && clip.tracks.some(({name}) => name.endsWith('.quaternion'))

/** Read the clip of a .glb or .fbx with a MetaHuman, Mixamo or SOMA skeleton. */
export async function readMotion(bytes: ArrayBuffer, file: string, options: ReadOptions = {}): Promise<ImportedClip> {
  const {root, animations} = await open(bytes, file)
  const fbx = /\.fbx$/i.test(file)
  const takes = animations.filter(moves)
  if (!takes.length) throw Error('no skeletal animation in this file')
  const clip = options.take === undefined ? takes[0] : takes.find(({name}) => name === options.take)
  if (!clip) throw Error('no take "' + options.take + '". It has: ' + takes.map(({name}) => name).join(', '))

  const nodes = new Map<string, Object3D>(),
    bindWorld = new Map<Object3D, Matrix4>()
  root.traverse(object => {
    const key = normalize(object.name)
    if (key && (!nodes.has(key) || (object as {isBone?: boolean}).isBone)) nodes.set(key, object)
    // An FBX may open on its first animated frame. The inverse bind matrices hold its real rest pose.
    const {isSkinnedMesh, isMesh, skeleton, geometry, material} = object as SkinnedMesh
    if (isSkinnedMesh && fbx)
      for (const [i, bone] of skeleton.bones.entries()) bindWorld.set(bone, skeleton.boneInverses[i].clone().invert())
    if (isMesh) {
      geometry.dispose()
      for (const m of [material as Mesh['material']].flat()) m?.dispose()
    }
  })
  const soma = nodes.has('leftshin')
  const joints: [joint: string, node: Object3D][] = []
  for (const [joint, name] of Object.entries(names)) {
    const other = soma ? name : mixamoName(joint, name)
    const node = nodes.get(normalize(joint)) ?? (other && nodes.get(normalize(other)))
    if (node) joints.push([joint, node])
  }
  const missing = needed.filter(joint => !joints.some(([name]) => name === joint))
  if (missing.length)
    throw Error('its skeleton has no ' + missing.join(', ') + ' (MetaHuman, Mixamo and SOMA names are known)')

  root.updateMatrixWorld(true)
  const size = new Vector3(),
    turn = new Quaternion(),
    place = new Vector3()
  const rest = joints.map(([, node]) => {
    const p = new Vector3(),
      q = new Quaternion()
    ;(bindWorld.get(node) ?? node.matrixWorld).decompose(p, q, size)
    return {p, q: q.normalize()}
  })
  const index = new Map(joints.map(([name], i) => [name, i]))
  const still = (joint: string) => rest[index.get(joint) ?? -1]?.p
  // Turn a figure whose rest pose looks elsewhere to the front. An FBX without a mesh has no rest pose to tell.
  const bound = !fbx || bindWorld.size > 0
  const across = still('thigh_l').clone().sub(still('thigh_r'))
  const front = new Quaternion()
  if (bound && Math.hypot(across.x, across.z) > 1e-6)
    front.setFromAxisAngle(new Vector3(0, 1, 0), Math.atan2(across.z, across.x))
  for (const {p, q} of rest) {
    p.applyQuaternion(front)
    q.premultiply(front)
  }
  if (!(still('pelvis').y - still('foot_l').y > 1e-4)) throw Error('its rest pose does not stand upright')

  const {from = 0} = options,
    to = Math.min(options.to ?? clip.duration, clip.duration)
  if (from >= to) throw Error('the clip is ' + clip.duration.toFixed(2) + ' s long, so nothing is left of it')
  if (to - from > MAX_CLIP_SECONDS)
    throw Error('it is longer than ' + MAX_CLIP_SECONDS + ' s; take a part with --from and --to')
  const frames = Math.max(2, Math.round((to - from) * importedFps) + 1),
    seconds = to - from
  const turns = new Int16Array(frames * joints.length * 4),
    places = new Float32Array(frames * paths.length * 3)
  const mixer = new AnimationMixer(root)
  const action = mixer.clipAction(clip).setLoop(LoopOnce, 1)
  action.clampWhenFinished = true
  action.play()
  const tracked = paths.map(joint => joints[index.get(joint) ?? -1]?.[1])
  for (let f = 0; f < frames; f++) {
    action.paused = false
    mixer.setTime(from + (seconds * f) / (frames - 1))
    root.updateMatrixWorld(true)
    for (const [i, [, node]] of joints.entries()) {
      node.matrixWorld.decompose(place, turn, size)
      turn.normalize().premultiply(front)
      for (const [k, v] of turn.toArray().entries()) turns[4 * (f * joints.length + i) + k] = Math.round(v * 32767)
    }
    for (const [i, node] of tracked.entries())
      if (node)
        place
          .setFromMatrixPosition(node.matrixWorld)
          .applyQuaternion(front)
          .toArray(places, 3 * (f * paths.length + i))
  }
  if (!places.every(Number.isFinite)) throw Error('its motion has numbers that are not finite')
  if (options.inPlace) settleHips(places, frames, still('pelvis'))
  return {
    from: file,
    seconds,
    frames,
    joints: joints.map(([name]) => name),
    rest: rest.flatMap(({p, q}) => [...p.toArray(), ...q.toArray()]).map(v => Number(v.toPrecision(7))),
    standing: bound && standing(still),
    data: pack(turns, places),
  }
}

/** Take the straight walk from the first to the last frame out of the paths, and center what is left. */
function settleHips(places: Float32Array, frames: number, home: Vector3) {
  const row = 3 * paths.length
  for (const axis of [0, 2]) {
    const start = places[axis],
      walk = places[(frames - 1) * row + axis] - start
    let mean = 0
    for (let f = 0; f < frames; f++) mean += (places[f * row + axis] - (walk * f) / (frames - 1)) / frames
    for (let f = 0; f < frames; f++)
      for (let i = 0; i < paths.length; i++)
        places[f * row + 3 * i + axis] += home.getComponent(axis) - mean - (walk * f) / (frames - 1)
  }
}

function pack(turns: Int16Array, places: Float32Array): string {
  const bytes = new Uint8Array(turns.byteLength + places.byteLength)
  bytes.set(new Uint8Array(places.buffer))
  bytes.set(new Uint8Array(turns.buffer), places.byteLength)
  let text = ''
  for (const byte of deflateSync(bytes, {level: 9})) text += String.fromCharCode(byte)
  return btoa(text)
}

function unpack({data, frames, joints}: ImportedClip) {
  const places = 4 * 3 * paths.length * frames,
    size = places + 2 * 4 * joints.length * frames
  // The size is known, so a damaged file cannot unpack into more than this.
  const bytes = inflateSync(
    Uint8Array.from(atob(data), c => c.charCodeAt(0)),
    {out: new Uint8Array(size)},
  )
  return {
    places: new Float32Array(bytes.buffer, 0, places / 4),
    turns: new Int16Array(bytes.buffer, places, (size - places) / 2),
  }
}

/** An imported clip from a project file, or an error that says it is damaged. */
export function checkedImport(clip: ImportedClip): ImportedClip {
  const {joints, rest} = clip
  let whole = rest.length === 7 * joints.length && rest.every(Number.isFinite)
  whole &&= needed.every(joint => joints.includes(joint)) && joints.every(joint => Object.hasOwn(names, joint))
  try {
    whole &&= unpack(clip).places.every(Number.isFinite)
  } catch {
    whole = false
  }
  if (!whole) throw Error('The imported animation clip is damaged.')
  return clip
}

/** The joint channels of an imported clip on one fitted body. */
function bindImport(clip: ImportedClip, body: ExternalBody, rest: Pick<RestShape, 'joints' | 'rotations'>): ClipBinder {
  const {joints, frames, seconds} = clip,
    {turns, places} = unpack(clip)
  const {jointNames, parents} = body
  const ids = new Map(jointNames.map((name, i) => [name, i]))
  const source = new Map(
    joints.map((name, i) => [
      name,
      {i, p: new Vector3().fromArray(clip.rest, 7 * i), q: new Quaternion().fromArray(clip.rest, 7 * i + 3)},
    ]),
  )
  const still = (joint: string) => source.get(joint)?.p,
    hip = still('pelvis')!
  const own = (joint: string) => new Vector3().fromArray(rest.joints, 3 * ids.get(joint)!)
  const height = hip.y - still('foot_l')!.y
  const hand = still('hand_l'),
    arm = still('upperarm_l')
  // Offsets are taken between like poses: arms out against arms out.
  const tPose = !!hand && !!arm && hand.y > arm.y - height * 0.16
  const base = tPose ? createPoser(body)(rest as RestShape, 't', {clearance: false}) : rest
  const binds = jointNames.map((_, i) => new Quaternion().fromArray(rest.rotations, i * 4).normalize())
  const local = binds.map((q, i) => (parents[i] < 0 ? q.clone() : binds[parents[i]].clone().invert().multiply(q)))
  const world = binds.map(q => q.clone())
  const mapped = jointNames.map((name, i) => {
    const from = source.get(name)
    if (!from) return undefined
    const ref = new Quaternion().fromArray(base.rotations, i * 4).normalize()
    const leg = /^(thigh|calf)(_[lr])$/.exec(name)
    if (leg) {
      const end = (leg[1] === 'thigh' ? 'calf' : 'foot') + leg[2]
      const ours = own(end).sub(own(name)).normalize(),
        theirs = still(end)!.clone().sub(from.p).normalize()
      ref.premultiply(new Quaternion().setFromUnitVectors(ours, theirs))
    }
    return {i: from.i, offset: from.q.clone().invert().multiply(ref)}
  })
  const scale = (own('pelvis').y - own('foot_l').y) / height
  const balls: Balls = {l: new Vector3(), r: new Vector3()}
  const plant = clip.standing
    ? footPlacer(body, rest, {hip, balls: {l: still('ball_l')!, r: still('ball_r')!}}, scale)
    : null
  const next = new Quaternion(),
    q = new Quaternion(),
    e = new Euler(),
    hips = new Vector3(),
    after = new Vector3()
  const pelvis = ids.get('pelvis')!
  return (time, d) => {
    const at = (Math.max(0, Math.min(1, time / seconds)) || 0) * (frames - 1),
      f = Math.min(frames - 2, Math.floor(at)),
      mix = at - f
    const point = (out: Vector3, path: number) =>
      out
        .fromArray(places, 3 * (f * paths.length + path))
        .lerp(after.fromArray(places, 3 * ((f + 1) * paths.length + path)), mix)
    for (const [i, joint] of mapped.entries()) {
      if (!joint) {
        world[i].copy(local[i])
        if (parents[i] >= 0) world[i].premultiply(world[parents[i]])
        continue
      }
      next.fromArray(turns, 4 * ((f + 1) * joints.length + joint.i)).normalize()
      world[i]
        .fromArray(turns, 4 * (f * joints.length + joint.i))
        .normalize()
        .slerp(next, mix)
        .multiply(joint.offset)
        .normalize()
    }
    point(hips, 0).sub(hip).multiplyScalar(scale)
    if (plant) {
      point(balls.l, 1)
      point(balls.r, 2)
      plant(world, hips, balls)
    }
    for (const [i, joint] of mapped.entries()) {
      if (!joint) continue
      q.copy(world[i])
      if (parents[i] >= 0) q.premultiply(next.copy(world[parents[i]]).invert())
      q.premultiply(next.copy(local[i]).invert())
      e.setFromQuaternion(q, 'ZYX')
      d[9 * i + 3] = e.x
      d[9 * i + 4] = e.y
      d[9 * i + 5] = e.z
    }
    hips.applyQuaternion(next.copy(world[parents[pelvis]]).invert()).toArray(d, 9 * pelvis)
  }
}

/** Raw controls of a face at rest: only the body moves. */
const neutral = new Float32Array(263)

/** A playable clip from an imported one. */
export function importedClip(id: string, clip: ImportedClip): PlayableClip {
  return {
    id,
    signature: id + ' ' + clip.data.length + ' ' + clip.data.slice(-64),
    label: id,
    length: clip.seconds,
    fps: (clip.frames - 1) / clip.seconds,
    frames: clip.frames,
    body: true,
    external: true,
    bind: (body, rest) => bindImport(clip, body, rest),
    sampler: () => () => ({raw: neutral}),
  }
}
