import {createLockSolver, lockDt} from './motion.ts'
import {packFan} from './friction.ts'
import {shakeForce} from '../dynamics.ts'
import {fromContact} from '../contact.ts'
import {fromScalp} from '../scalp-field.ts'
import type {StudioGroom} from '../../types/hair.ts'
import type {GameClipInput, GameHairFields, LockRig} from '../../types/hair-locks.ts'

// The sample uses the very same impulse, scalp and dressed field as Shake.
// Bake in portrait space. Applying the head transform again would double it.
export function gameShake(
  rig: LockRig,
  settings: StudioGroom,
  {colliders, scalp, contact}: GameHairFields,
  onProgress: (value: number) => void = () => {},
): GameClipInput {
  const fps = 30,
    steps = Math.round(1 / (fps * lockDt)),
    motion: Float32Array[] = [],
    fan: Uint8Array[] = []
  const solver = createLockSolver(rig, settings, {
    colliders,
    scalp: fromScalp(scalp!),
    contact: fromContact(contact!),
  } as Parameters<typeof createLockSolver>[2])
  for (let frame = 0; frame < 90; frame++) {
    for (let i = 0; i < steps; i++) {
      const time = (frame * steps + i) * lockDt
      ;(solver.step as (t: number, s: number) => Float32Array)(time, shakeForce(time))
    }
    motion.push(solver.delta.slice())
    fan.push(packFan(solver.fan))
    if (frame % 9 === 8) onProgress((frame + 1) / 90)
  }
  // Shake uses one static dressed field and has no moving support track.
  return {motion, fan, fps, clipName: 'Shake', sample: true, loop: false}
}
