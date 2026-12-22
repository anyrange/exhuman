import {Quaternion} from 'three'
import {loadClip} from './clip.ts'
import {eyeMotion, eyeChannels} from '../portrait/eye-motion.ts'
import type {PlayableClip, Routine} from '../types/motion.ts'

// The animation library keeps the full recorded take. Body has a shorter
// turn-around, with enough time to settle on both legs before returning.
export const routineLength = 5
export const routines: Record<string, Routine> = {
  standard: {label: 'Standard', travel: 1, cues: [[0.85, 'smile', 0.65]]},
  quiet: {label: 'Quiet idle', travel: 0.72, cues: []},
  expressive: {
    label: 'Expressive',
    travel: 1,
    cues: [
      [0, 'surprise', 0.72],
      [1.9, 'smile', 1],
    ],
  },
}
function ease(t: number): number {
  t = Math.max(0, Math.min(1, t))
  return t * t * (3 - 2 * t)
}
function mix(a: Float32Array, b: Float32Array, t: number): void {
  for (let j = 0; j < a.length; j++) a[j] += t * (b[j] - a[j])
}

// Pre-sample the same idle glances, blinks and pupil response used by
// Animate eyes. Workers starting anywhere in the loop get identical cues.
function eyeTrack(fps: number) {
  const step = eyeMotion(1)
  return Array.from({length: routineLength * fps}, (_, i) => {
    const sample = {...step(i ? 1 / fps : 0)}
    const gain = ease(Math.min(i / fps, routineLength - i / fps) / 0.4)
    for (const k in sample) sample[k as keyof typeof sample] *= gain
    return sample
  })
}

export async function loadRoutine(
  id: string,
  get: (id: string) => Promise<PlayableClip> = loadClip,
  names?: string[],
): Promise<PlayableClip> {
  const {travel, cues} = routines[id]
  const idle = await get('Idle')
  // Procedural accents act only on expression controls, leaving Idle's other channels alone.
  const accents: Record<string, Record<string, number>> = {
    smile: {mouthCornerPullL: 0.62, mouthCornerPullR: 0.62, eyeCheekRaiseL: 0.32, eyeCheekRaiseR: 0.32},
    surprise: {
      browRaiseInL: 0.5,
      browRaiseInR: 0.5,
      browRaiseOuterL: 0.45,
      browRaiseOuterR: 0.45,
      eyeWidenL: 0.34,
      eyeWidenR: 0.34,
      jawOpen: 0.18,
    },
  }
  const channels = cues.map(([, kind]) =>
    Object.entries(accents[kind])
      .map(([key, value]): [number, number] => [names?.indexOf(key) ?? -1, value])
      .filter(([i]) => i >= 0),
  )
  const eyes = names && eyeTrack(idle.fps)
  function sampler() {
    const body = idle.sampler(),
      opening = idle.sampler()
    return (time: number) => {
      const t = ((time % routineLength) + routineLength) % routineLength
      // Crossfade two moving portions of Idle over the final 800 ms.
      // Both position and velocity then match across the wrap.
      const pose = body(t + 0.8)
      if (t > 4.2) {
        const start = opening(t - 4.2),
          w = ease((t - 4.2) / 0.8)
        for (const key of ['translations', 'scales', 'raw'] as const) mix(pose[key]!, start[key]!, w)
        const q = pose.rotations
        // @ts-expect-error three types slerpFlat's buffers as number[]; it reads and writes typed arrays alike
        for (let i = 0; i < q.length; i += 4) Quaternion.slerpFlat(q, i, q, i, start.rotations, i, w)
      }
      pose.stance = travel * (0.8 - 1.72 * ease((t - 0.35) / 1.85) + 1.72 * ease((t - 2.9) / 1.85))
      for (const [i, [start, , strength]] of cues.entries()) {
        const end = cues[i + 1]?.[0] ?? routineLength
        if (t <= start || t >= end) continue
        const w = strength * ease(Math.min(t - start, end - t) / 0.82)
        for (const [index, value] of channels[i]) pose.raw[index] += (value - pose.raw[index]) * w
      }
      if (eyes) {
        const eye = eyes[Math.round(t * idle.fps) % eyes.length]
        pose.raw.set(eyeChannels(names, pose.raw)(eye))
        pose.pupil = eye.pupil
      }
      return pose
    }
  }
  return {...idle, id, length: routineLength, frames: routineLength * idle.fps + 1, planted: true, sampler}
}
