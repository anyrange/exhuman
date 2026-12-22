import {loadRoutine} from './routines.ts'
import {readClip} from './clip.ts'
import {HEAD} from '../head/archive.ts'
import {faceReference, refitPreviewFace} from './preview-face.ts'
import {Quaternion} from 'three'
import type {EpicEngine} from '../types/engine.ts'
import type {EpicFrame} from '../types/frame.ts'
import type {
  CapturedTake,
  ClipPose,
  PlayableClip,
  PreviewChannels,
  PreviewInput,
  PreviewKey,
  TakeContext,
} from '../types/motion.ts'

// Capture the selected source channels, including custom sequence pairs and
// externally bound rigs. No player functions or editor objects cross threads.
export function captureTake(
  ctx: TakeContext,
  clip: PlayableClip,
  {voice = false, body = true, face = true}: {voice?: boolean; body?: boolean; face?: boolean} = {},
): CapturedTake {
  const fps = voice ? 50 : Math.min(60, Math.max(30, Math.round(clip.fps)))
  const count = Math.max(2, Math.ceil(clip.length * fps - 1e-7) + 1)
  const stride = clip.rightToe ? 1 : Math.max(1, Math.round(fps / (clip.external ? 20 : 10)))
  const keys = Math.ceil((count - 1) / stride) + 1
  if (!Number.isFinite(keys) || keys > 30000) throw Error('Choose a shorter take for the local animation cache.')
  const physics = ctx.dynamics.enabled
  if (clip.baked) return {fps, count, stride, length: clip.length, bytes: clip.bytes, physics: false}
  const move = body && !!clip.body
  const external = move && clip.external
  const bind = external && clip.bind!(ctx.runtime.root as EpicEngine, (ctx.model as EpicFrame).rest)
  const width = external ? ctx.runtime.root.jointNames.length * 9 : 342 * 7
  const sample = clip.sampler()
  const raw = face && (clip.face || clip.seated) ? new Float32Array(count * 263) : null
  const motion = move ? new Float32Array(width * keys) : null
  for (let i = 0; i < count; i++) {
    const t = Math.min(clip.length, i / fps)
    const key = i % stride === 0 || i === count - 1
    if (!raw && !key) continue
    const pose = sample(t)
    if (raw) raw.set(pose.raw, 263 * i)
    if (!motion || !key) continue
    const start = Math.ceil(i / stride) * width
    if (bind) bind(t, motion.subarray(start, start + width))
    else {
      motion.set(pose.rotations!, start)
      motion.set(pose.translations!, start + 342 * 4)
    }
  }
  return {
    fps,
    count,
    stride,
    physics,
    length: clip.length,
    width,
    motion,
    raw,
    voice,
    external: !!external,
    planted: !!clip.planted,
    rightToe: !!clip.rightToe,
  }
}
export async function takeTrack(take: CapturedTake, tracks: Record<string, ArrayBuffer>): Promise<PlayableClip> {
  const {length, fps, count, stride, raw, motion, width, external, planted, rightToe, voice} = take
  const idle = voice && (await loadRoutine('quiet', id => readClip(id, tracks.Idle)))
  const index = (t: number) => Math.max(0, Math.min(count - 1, Math.round(t * fps)))
  return {
    length,
    fps,
    body: !!motion || voice,
    face: !!raw,
    external,
    rightToe,
    planted: voice || planted,
    bind: () => (t: number, d: Float32Array | Float64Array) => {
      const k = Math.ceil(index(t) / stride) * width!
      d.set(motion!.subarray(k, k + width!))
    },
    sampler() {
      const stand = idle && idle.sampler()
      return (t: number) => {
        const i = index(t),
          k = Math.ceil(i / stride) * width!
        const pose: ClipPose = stand ? {...stand(t)} : ({} as ClipPose)
        if (raw) pose.raw = raw.subarray(i * 263, i * 263 + 263)
        if (motion && !external) {
          pose.rotations = motion.subarray(k, k + 342 * 4)
          pose.translations = motion.subarray(k + 342 * 4, k + width!)
        }
        return pose
      }
    },
  }
}

// Solve the face between physics keys before playback. Store only the
// facial deltas from the interpolated body, at 0.01 mm precision.
export function bakeFaceKeys(input: PreviewInput & {take: CapturedTake}) {
  const {take, body, model} = input
  if (!take.raw || take.stride === 1) return
  const fit = refitPreviewFace(input, faceReference(model, body))
  return (a: PreviewKey, b: PreviewKey, first: number): void => {
    const steps = Math.min(take.stride, take.count - 1 - first)
    const parts = a.positions.slice(0, 6)
    const sizes = parts.map((p, i) => (i ? p.length : 3 * HEAD))
    const size = sizes.reduce((n, v) => n + v, 0)
    a.expressions = []
    for (let i = 1; i < steps; i++) {
      const f = i / steps
      const mix = parts.map((p, j) => {
        const out = new Float32Array(sizes[j]),
          q = b.positions[j]
        for (let k = 0; k < out.length; k++) out[k] = p[k] + (q[k] - p[k]) * f
        return out
      })
      const rotations = a.rotations.slice()
      for (let k = 0; k < rotations.length; k += 4)
        // @ts-expect-error three types slerpFlat's buffers as number[]; it reads and writes typed arrays alike
        Quaternion.slerpFlat(rotations, k, a.rotations, k, b.rotations, k, f)
      const pose = {
        positions: mix.map(p => p.slice()),
        rotations,
        raw: take.raw!.subarray((first + i) * 263, (first + i + 1) * 263),
      }
      fit(pose)
      const delta = new Int16Array(size)
      let at = 0
      for (let j = 0; j < mix.length; j++)
        for (let k = 0; k < sizes[j]; k++) {
          const d = (pose.positions[j][k] - mix[j][k]) * 1e5
          delta[at++] = Math.max(-32767, Math.min(32767, Math.round(d)))
        }
      a.expressions.push(delta)
    }
  }
}
export function restoreFaceKey(
  out: Pick<PreviewChannels, 'positions' | 'raw'>,
  delta: Int16Array,
  raw: Float32Array,
): void {
  let at = 0
  for (let j = 0; j < 6; j++) {
    const p = out.positions[j],
      n = j ? p.length : 3 * HEAD
    for (let i = 0; i < n; i++) p[i] += delta[at++] * 0.00001
  }
  out.raw.set(raw)
}
