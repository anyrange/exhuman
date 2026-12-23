// Animation clips of a dressed export. A clip is sampled on the full rig, whose helper joints and
// correctives shape the pose, and written for the joints the file keeps.
import * as T from 'three'
import type {ExpressionPose, HeadedEngine, MotionClip, RigAssembly, RigFrame, RigProgress} from '../types/rig.ts'
import type {EditorState} from '../types/state.ts'
import {animateIdentity} from '../motion/frame.ts'
import {resetAssembly, setBodyPose} from './animation.ts'
import {facialTransfer} from './transfer.ts'

/** How far a key left out may be from the line between its neighbours: metres, quaternion parts, weight. */
const tolerance = {position: 0.00004, quaternion: 0.0002, scale: 0.0004, weights: 0.003}
const maxFrames = 5500

/** The local transforms of one clip, for the joints and expressions of a file. */
export interface SampledClip {
  name: string
  times: Float32Array
  /** 10 floats per bone and frame: position, rotation, scale. */
  joints: Float32Array
  /** Raw controls of the face, 263 per frame. */
  raw: Float32Array
}

/** The nearest ancestor of a bone among `kept`, as its index, or -1. */
export function parentsAmong(kept: T.Object3D[]): Int32Array {
  const index = new Map(kept.map((bone, i) => [bone, i]))
  return Int32Array.from(kept, bone => {
    let parent = bone.parent
    while (parent && !index.has(parent)) parent = parent.parent
    return parent ? index.get(parent)! : -1
  })
}

/** Pose the full rig through each clip and note the kept bones, each relative to its nearest kept ancestor. */
export async function sampleClips(
  rig: RigAssembly,
  b: HeadedEngine,
  m: RigFrame,
  state: EditorState,
  clips: readonly MotionClip[],
  kept: T.Bone[] = rig.bones,
  progress?: RigProgress,
): Promise<SampledClip[]> {
  const parents = parentsAmong(kept),
    full = kept.length === rig.bones.length
  const inverse = new T.Matrix4(),
    local = new T.Matrix4()
  const position = new T.Vector3(),
    quaternion = new T.Quaternion(),
    scale = new T.Vector3()
  // Only the full rig has facial joints. Blendshapes move the face of a reduced one.
  const transfer = full ? facialTransfer(rig, b, m, state.head) : null
  const sampled: SampledClip[] = []
  try {
    for (const clip of clips) {
      const frames = Math.max(2, Math.round(clip.length * clip.fps) + 1)
      if (frames > maxFrames) throw Error('Clip "' + clip.id + '" is too long to export.')
      const times = Float32Array.from({length: frames}, (_, i) => Math.min(i / clip.fps, clip.length))
      const joints = new Float32Array(frames * kept.length * 10),
        raw = new Float32Array(frames * 263)
      const sample = clip.sampler()
      const body = clip.body && animateIdentity(b, m, state, clip, {faceTrack: false, captureLocal: true})
      if (!body) resetAssembly(rig)
      for (let f = 0; f < frames; f++) {
        if (body) setBodyPose(rig, b, body.pose(times[f], !f))
        const face = sample(times[f]).raw
        raw.set(face, f * 263)
        if (transfer) rig.expression(face, transfer)
        else rig.root.updateMatrixWorld(true)
        for (const [i, bone] of kept.entries()) {
          const at = (f * kept.length + i) * 10
          if (full) {
            bone.position.toArray(joints, at)
            quaternion.copy(bone.quaternion)
            bone.scale.toArray(joints, at + 7)
          } else {
            const parent = parents[i] < 0 ? rig.root : kept[parents[i]]
            local.multiplyMatrices(inverse.copy(parent.matrixWorld).invert(), bone.matrixWorld)
            local.decompose(position, quaternion, scale)
            position.toArray(joints, at)
            scale.toArray(joints, at + 7)
          }
          if (f) {
            const last = at - kept.length * 10 + 3
            const dot =
              quaternion.x * joints[last] +
              quaternion.y * joints[last + 1] +
              quaternion.z * joints[last + 2] +
              quaternion.w * joints[last + 3]
            if (dot < 0) quaternion.set(-quaternion.x, -quaternion.y, -quaternion.z, -quaternion.w)
          }
          quaternion.toArray(joints, at + 3)
        }
        if (progress && f % 15 === 0) await progress(f, frames)
      }
      if (!joints.every(Number.isFinite)) throw Error('Clip "' + clip.id + '" has a pose that cannot be solved.')
      sampled.push({name: clip.id ?? 'Clip', times, joints, raw})
    }
  } finally {
    resetAssembly(rig)
  }
  return sampled
}

/** The frames that a straight line between kept keys cannot stand in for, first and last included. */
export function keyFrames(data: ArrayLike<number>, stride: number, times: ArrayLike<number>, limit: number): number[] {
  const count = times.length,
    keep = new Uint8Array(count)
  keep[0] = keep[count - 1] = 1
  const open: [number, number][] = [[0, count - 1]]
  while (open.length) {
    const [a, b] = open.pop()!
    let worst = limit,
      at = -1
    for (let i = a + 1; i < b; i++) {
      const t = (times[i] - times[a]) / (times[b] - times[a])
      for (let k = 0; k < stride; k++) {
        const line = data[a * stride + k] + t * (data[b * stride + k] - data[a * stride + k])
        const off = Math.abs(data[i * stride + k] - line)
        if (off > worst) {
          worst = off
          at = i
        }
      }
    }
    if (at < 0) continue
    keep[at] = 1
    open.push([a, at], [at, b])
  }
  return [...keep.keys()].filter(i => keep[i])
}

function track(
  Type: new (name: string, times: Float32Array, values: Float32Array) => T.KeyframeTrack,
  name: string,
  times: Float32Array,
  data: Float32Array,
  stride: number,
  limit: number,
  rest?: ArrayLike<number>,
): T.KeyframeTrack | undefined {
  const moves = data.some((v, i) => Math.abs(v - (rest ? rest[i % stride] : 0)) > limit / 4)
  if (!moves) return
  const keys = keyFrames(data, stride, times, limit)
  // A channel that never changes still has to differ from the bind pose, with one value at both ends.
  const values = new Float32Array(keys.length * stride)
  for (const [i, f] of keys.entries()) values.set(data.subarray(f * stride, (f + 1) * stride), i * stride)
  return new Type(
    name,
    Float32Array.from(keys, f => times[f]),
    values,
  )
}

/**
 * The expression weights, 0 to 1, whose controls add up closest to `raw`. Blendshapes are all a game
 * face has, while a clip speaks to the rig's own controls.
 */
export function expressionWeights(controls: readonly string[], poses: readonly ExpressionPose[]) {
  const rows = poses.map(({channels}) =>
    Object.entries(channels).map(([name, value]): [number, number] => [controls.indexOf(name), value]),
  )
  const gram = rows.map(a =>
    rows.map(b => a.reduce((sum, [i, v]) => sum + v * (b.find(([k]) => k === i)?.[1] ?? 0), 0)),
  )
  return (raw: ArrayLike<number>, out: Float32Array): Float32Array => {
    const goal = rows.map(row => row.reduce((sum, [i, v]) => sum + v * raw[i], 0))
    out.fill(0)
    if (goal.every(v => v < 1e-6)) return out
    for (let pass = 0; pass < 40; pass++) {
      let change = 0
      for (let i = 0; i < rows.length; i++) {
        if (!gram[i][i]) continue
        let rest = goal[i]
        for (let k = 0; k < rows.length; k++) if (k !== i) rest -= gram[i][k] * out[k]
        const next = Math.max(0, Math.min(1, rest / gram[i][i]))
        change = Math.max(change, Math.abs(next - out[i]))
        out[i] = next
      }
      if (change < 1e-4) break
    }
    return out
  }
}

/** Write the sampled clips for `bones` as they stand now, raised by `lift`, and for every expression under `out`. */
export function clipTracks(
  sampled: readonly SampledClip[],
  bones: T.Bone[],
  {
    lift = 0,
    faces = [],
    weigh,
    names = [],
  }: {
    lift?: number
    faces?: T.Mesh[]
    weigh?: ReturnType<typeof expressionWeights>
    /** The expressions `weigh` answers, in order. */
    names?: readonly string[]
  } = {},
): T.AnimationClip[] {
  const parents = parentsAmong(bones),
    count = bones.length
  return sampled.map(({name, times, joints, raw}) => {
    const tracks: (T.KeyframeTrack | undefined)[] = []
    for (const [i, bone] of bones.entries()) {
      const column = (from: number, size: number) => {
        const data = new Float32Array(times.length * size)
        for (let f = 0; f < times.length; f++)
          for (let k = 0; k < size; k++) data[f * size + k] = joints[(f * count + i) * 10 + from + k]
        return data
      }
      const position = column(0, 3)
      if (parents[i] < 0) for (let k = 1; k < position.length; k += 3) position[k] += lift
      const rotation = column(3, 4),
        rest = bone.quaternion.toArray()
      if (rest.reduce((sum, v, k) => sum + v * rotation[k], 0) < 0)
        for (let k = 0; k < rotation.length; k++) rotation[k] *= -1
      const path = bone.uuid + '.'
      tracks.push(
        track(
          T.VectorKeyframeTrack,
          path + 'position',
          times,
          position,
          3,
          tolerance.position,
          bone.position.toArray(),
        ),
        track(T.QuaternionKeyframeTrack, path + 'quaternion', times, rotation, 4, tolerance.quaternion, rest),
        track(T.VectorKeyframeTrack, path + 'scale', times, column(7, 3), 3, tolerance.scale, bone.scale.toArray()),
      )
    }
    if (weigh && faces.length) {
      const weights = new Float32Array(times.length * names.length),
        row = new Float32Array(names.length)
      for (let f = 0; f < times.length; f++)
        weights.set(weigh(raw.subarray(f * 263, f * 263 + 263), row), f * row.length)
      for (const mesh of faces) {
        const targets = (mesh.geometry.morphAttributes.position ?? []).map(({name}) => names.indexOf(name))
        const data = new Float32Array(times.length * targets.length)
        for (let f = 0; f < times.length; f++)
          for (const [k, from] of targets.entries())
            data[f * targets.length + k] = from < 0 ? 0 : weights[f * names.length + from]
        tracks.push(
          track(
            T.NumberKeyframeTrack,
            mesh.uuid + '.morphTargetInfluences',
            times,
            data,
            targets.length,
            tolerance.weights,
          ),
        )
      }
    }
    return new T.AnimationClip(
      name,
      times.at(-1),
      tracks.filter(found => found !== undefined),
    )
  })
}
