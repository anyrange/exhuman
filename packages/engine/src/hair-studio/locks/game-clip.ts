// @ts-nocheck -- phase-1 untyped; remove when typed (batch B15)
import {createLockSolver, lockDt} from './motion.ts'
import {packFan} from './friction.ts'
import {shakeForce} from '../dynamics.ts'
import {fromContact} from '../contact.ts'
import {fromScalp} from '../scalp-field.ts'

// The sample uses the very same impulse, scalp and dressed field as Shake.
// Bake in portrait space. Applying the head transform again would double it.
export function gameShake(rig, settings, {colliders, scalp, contact}, onProgress = () => {}) {
  const fps = 30,
    steps = Math.round(1 / (fps * lockDt)),
    motion = [],
    fan = []
  const solver = createLockSolver(rig, settings, {colliders, scalp: fromScalp(scalp), contact: fromContact(contact)})
  for (let frame = 0; frame < 90; frame++) {
    for (let i = 0; i < steps; i++) {
      const time = (frame * steps + i) * lockDt
      solver.step(time, shakeForce(time))
    }
    motion.push(solver.delta.slice())
    fan.push(packFan(solver.fan))
    if (frame % 9 === 8) onProgress((frame + 1) / 90)
  }
  // Shake uses one static dressed field and has no moving support track.
  return {motion, fan, fps, clipName: 'Shake', sample: true, loop: false}
}
