import {Matrix4, Quaternion, Vector3} from 'three'
import {scalpOrigin} from '../scalp-field.ts'
import {createLockSolver, lockDt} from './motion.ts'
import type {ContactField} from '../../types/hair.ts'
import type {LockRig} from '../../types/hair-locks.ts'
import type {
  LockContactSurface,
  LockMotionSettings,
  LockSolver,
  LockSolverOptions,
} from '../../types/hair-lock-render.ts'

const rate = 1 / lockDt
const maxSteps = 4
const stillAngle = Math.cos(0.0004 / 2)
const stillDistance2 = 0.00006 ** 2

// Ordinary playback has no precomputed keys. Resample the moving scalp at
// 60 Hz before taking derivatives, including on displays faster than 60 Hz.
// The field has its own (lower) update rate and stays valid until replaced.
export function createLiveLocks(
  rig: LockRig,
  settings: LockMotionSettings,
  options: LockSolverOptions = {},
): {
  solver: LockSolver
  update: (matrix: Matrix4, time: number, field?: LockContactSurface | ContactField | null) => Float32Array
  reset: () => void
} {
  const solver = createLockSolver(rig, settings, options)
  const rest = solver.snapshot()
  const rotation = new Matrix4(),
    pivot = new Vector3(...(scalpOrigin as [number, number, number]))
  const from = new Vector3(),
    to = new Vector3(),
    sample = new Vector3(),
    center = new Vector3()
  const qa = new Quaternion(),
    qb = new Quaternion(),
    q = new Quaternion(),
    orientation = new Quaternion()
  const inverse = new Quaternion(),
    turn = new Quaternion()
  const speed = new Vector3(),
    spin = new Vector3(),
    target = new Vector3()
  const force = new Vector3(),
    angular = new Vector3(),
    acceleration = new Float32Array(3)
  let last: number | undefined,
    lastField: number | undefined,
    carry = 0,
    contact = options.contact

  function reset(): void {
    solver.restore(rest)
    last = lastField = undefined
    carry = 0
    speed.set(0, 0, 0)
    spin.set(0, 0, 0)
  }

  function step(time: number, scale: number): void {
    // Ignore fit noise relative to the last accepted pose. Tiny real motion
    // still accumulates. Filter velocity to damp alternating duplicate clip
    // samples, then differentiate in world space before going head-local.
    force.copy(speed)
    if (center.distanceToSquared(sample) > stillDistance2) {
      target.subVectors(sample, center).multiplyScalar(rate * scale)
      center.copy(sample)
    } else target.set(0, 0, 0)
    speed.lerp(target, 0.4)
    force
      .sub(speed)
      .multiplyScalar(rate * scale)
      .addScaledVector(speed, -12)
    force.y -= 5

    angular.copy(spin)
    if (Math.abs(q.dot(orientation)) < stillAngle) {
      turn.copy(q).multiply(inverse.copy(orientation).invert())
      target.set(turn.x, turn.y, turn.z).multiplyScalar((turn.w < 0 ? -2 : 2) * rate * scale)
      orientation.copy(q)
    } else target.set(0, 0, 0)
    spin.lerp(target, 0.4)
    angular
      .sub(spin)
      .multiplyScalar(rate * scale)
      .addScaledVector(spin, -12)
    inverse.copy(orientation).invert()
    force.applyQuaternion(inverse).clampLength(0, 15).toArray(acceleration)
    angular.applyQuaternion(inverse).clampLength(0, 60)
    solver.step(time, 0, acceleration, angular)
  }

  function update(matrix: Matrix4, time: number, field?: LockContactSurface | ContactField | null): Float32Array {
    to.copy(pivot).applyMatrix4(matrix)
    qb.setFromRotationMatrix(rotation.extractRotation(matrix)).normalize()
    if (!Number.isFinite(time + to.x + to.y + to.z + qb.w)) return solver.delta
    const elapsed = time - last!
    // A seek, a tab suspension or a discontinuous cut is not an impulse.
    if (
      last !== undefined &&
      (elapsed < 0 ||
        elapsed > 0.25 ||
        to.distanceToSquared(from) > (0.055 + elapsed * 3) ** 2 ||
        Math.abs(qa.dot(qb)) < Math.cos(Math.min(1.3, 0.25 + elapsed * 14) / 2))
    )
      reset()
    if (field !== undefined && (field !== contact || lastField === undefined)) {
      const dt = time - lastField!
      solver.setContact(field, dt > 0 && dt <= 0.25 ? Math.max(1, Math.round(dt * rate)) : 0)
      contact = field
      lastField = time
    }
    if (last === undefined) {
      center.copy(to)
      sample.copy(to)
      orientation.copy(qb)
      q.copy(qb)
      step(time, 1)
    } else if (elapsed > 0) {
      // Bound catch-up work after a long render. Spread the whole interval
      // over the available steps, preserving velocity in wall-clock units.
      const duration = Math.min(elapsed, maxSteps * lockDt),
        scale = duration / elapsed
      carry += duration
      while (carry + 1e-9 >= lockDt) {
        carry = Math.max(0, carry - lockDt)
        const t = 1 - carry / duration
        sample.lerpVectors(from, to, t)
        q.slerpQuaternions(qa, qb, t)
        step(time - carry / scale, scale)
      }
    }
    from.copy(to)
    qa.copy(qb)
    last = time
    return solver.delta
  }
  return {solver, update, reset}
}
