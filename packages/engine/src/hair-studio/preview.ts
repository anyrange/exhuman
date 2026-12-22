import {Matrix4, Object3D, Quaternion, Vector3} from 'three'
import {follower} from '../portrait/surface.ts'
import {projector} from '../portrait/attachment.ts'
import {N, preset, style} from './curves.ts'
import {scalpField, scalpOrigin, earColliders} from './scalp-field.ts'
import {contactField} from './contact.ts'
import {blendContacts, followerContacts} from './follower-contact.ts'
import {simulate, dt} from './dynamics.ts'
import {createLockSolver, lockDt, smoothLockSeam} from './locks/motion.ts'
import {createLockField} from './locks/field.ts'
import {packFan} from './locks/friction.ts'
import type {HeadFrame} from '../types/frame.ts'
import type {LockRig} from '../types/hair-locks.ts'
import type {LockSeamSample} from '../types/hair-lock-render.ts'
import type {
  HairPreviewAdvance,
  HairPreviewSnapshot,
  PreviewHairBody,
  PreviewHairConfig,
  PreviewHairFrame,
  PreviewHairSample,
  PreviewLayout,
  SurfaceLayer,
} from '../types/hair.ts'

// The fitted scalp and dressed torso fields cover the rest of the body.
export {earColliders}

// Both solvers receive the same measured head motion. Only the dense reference
// uses per-fiber contact corrections. Hybrid works on fitted lock envelopes.
export function previewHair(
  body: PreviewHairBody,
  head: HeadFrame | null | undefined,
  {settings, src, rest, rig}: PreviewHairConfig,
  fps: number,
  maxSteps = Infinity,
): HairPreviewAdvance {
  const field = scalpField(body, head)
  const surface = new Matrix4()
  const updateField = rig ? createLockField() : contactField
  let contact: ReturnType<ReturnType<typeof createLockField>> | ReturnType<typeof contactField> | undefined,
    solver: ReturnType<typeof createLockSolver> | ReturnType<typeof simulate>
  if (rig) {
    solver = createLockSolver(rig as LockRig, settings!, {
      scalp: field,
      colliders: earColliders as never[],
    })
  } else {
    const base = (src ? {src} : preset(settings!.cut)) as {src: Float32Array}
    const roots = new Float32Array(base.src.length / N)
    for (let k = 0; k < roots.length; k += 3) roots.set(base.src.subarray(k * N, k * N + 3), k)
    const fitted = roots.slice()
    projector(body, true, true)(roots)(fitted, head as HeadFrame | undefined)
    const styled = style(base, settings!, fitted)
    if (rest) styled.out.set(rest as Float32Array)
    solver = simulate(styled, settings!, earColliders as never[], field, {
      project: (p, k, m) => (contact as ReturnType<typeof contactField>).project(p, k, m),
    })
  }
  const parent = new Object3D(),
    follow = follower(body.anchor, parent)
  const previous = new Quaternion(),
    delta = new Quaternion(),
    inverse = new Quaternion()
  const pivot = new Vector3(...scalpOrigin),
    center = new Vector3(),
    lastCenter = new Vector3()
  const velocity = new Vector3(),
    omega = new Vector3(),
    lastVelocity = new Vector3(),
    lastOmega = new Vector3()
  const force = new Vector3(),
    angular = new Vector3(),
    gravity = new Vector3()
  const steps = Math.min(maxSteps, Math.round(1 / (fps * dt)))
  let first = true,
    lastTime: number | undefined,
    carry = 0
  function fitSurface(frame: PreviewHairFrame, layers: SurfaceLayer[]): void {
    follow(frame.positions, frame.head!.anchor)
    contact = updateField(
      [{positions: frame.positions, index: body.triangles, anchor: body.anchor}, ...layers],
      surface.copy(parent.matrix).invert(),
    )
  }
  function advance(frame: PreviewHairFrame, time: number, layers: SurfaceLayer[] = []): Float32Array {
    const elapsed = rig && lastTime !== undefined ? Math.max(0, time - lastTime) : 1 / fps
    if (!elapsed) return solver.delta.slice()
    fitSurface(frame, layers)
    lastTime = time
    const rate = rig ? 1 / elapsed : fps
    const q = parent.quaternion
    inverse.copy(q).invert()
    center.copy(pivot).applyMatrix4(parent.matrix)
    if (first) {
      previous.copy(q)
      lastCenter.copy(center)
      first = false
    }
    velocity.subVectors(center, lastCenter).multiplyScalar(rate)
    delta.copy(q).multiply(previous.invert())
    omega.set(delta.x, delta.y, delta.z).multiplyScalar((delta.w < 0 ? -2 : 2) * rate)
    // The last interval of a streamed take can be shorter. Use relative air
    // drag at each lock, including the lever arm of a rolling head.
    force.subVectors(lastVelocity, velocity).multiplyScalar(rate).addScaledVector(velocity, -12)
    angular.subVectors(lastOmega, omega).multiplyScalar(rate).addScaledVector(omega, -12)
    gravity.set(0, -5, 0).applyQuaternion(inverse)
    force.applyQuaternion(inverse).add(gravity).clampLength(0, 15)
    angular.applyQuaternion(inverse).clampLength(0, 60)
    previous.copy(q)
    lastCenter.copy(center)
    lastVelocity.copy(velocity)
    lastOmega.copy(omega)
    const acceleration = force.toArray()
    if (rig) {
      // Integrate on one fixed clock even for 24/25 fps or fractional final
      // samples. The remainder belongs to the checkpoint, not the page.
      carry += elapsed
      ;(solver as ReturnType<typeof createLockSolver>).setContact(
        contact as ReturnType<ReturnType<typeof createLockField>>,
        Math.floor((carry + 1e-9) / lockDt),
      )
      while (carry + 1e-9 >= lockDt) {
        carry -= lockDt
        ;(solver as ReturnType<typeof createLockSolver>).step(time - carry, 0, acceleration, angular)
      }
    } else
      for (let i = 0; i < steps; i++)
        (solver as ReturnType<typeof simulate>).step(time + i * dt, 0, acceleration, angular)
    return solver.delta.slice()
  }
  if (rig) {
    ;(advance as HairPreviewAdvance).delta = solver.delta
    ;(advance as HairPreviewAdvance).stats = (solver as ReturnType<typeof createLockSolver>).stats
    ;(advance as HairPreviewAdvance).support = () =>
      (contact as ReturnType<ReturnType<typeof createLockField>> | undefined)?.support()
    ;(advance as HairPreviewAdvance).fan = () => packFan((solver as ReturnType<typeof createLockSolver>).fan)
    // The overlapping page endpoint is already available on seek. Rebuild
    // its material reference without storing a dressed mesh per checkpoint.
    ;(advance as HairPreviewAdvance).prime = fitSurface
    ;(advance as HairPreviewAdvance).snapshot = () => ({
      first,
      lastTime,
      carry,
      previous: previous.toArray(),
      center: lastCenter.toArray(),
      velocity: lastVelocity.toArray(),
      omega: lastOmega.toArray(),
      state: (solver as ReturnType<typeof createLockSolver>).snapshot(),
    })
    ;(advance as HairPreviewAdvance).restore = (s: HairPreviewSnapshot) => {
      ;(updateField as {reset(): void}).reset()
      ;(solver as ReturnType<typeof createLockSolver>).restore(s.state)
      previous.fromArray(s.previous)
      lastCenter.fromArray(s.center)
      lastVelocity.fromArray(s.velocity)
      lastOmega.fromArray(s.omega)
      first = s.first
      lastTime = s.lastTime
      carry = s.carry
    }
  } else
    (advance as HairPreviewAdvance).contacts = fibers =>
      (followerContacts as (f: unknown, d: unknown, c: unknown) => Uint32Array)(fibers, solver.delta, contact)
  return advance as HairPreviewAdvance
}

// Integrate one continuous pass on the final sewn, blended loop. The
// preceding tail warms up inertia and eliminates worker-boundary resets.
export function fitHairLoop(
  {body, model, groom}: {body: PreviewHairBody; model: {head?: HeadFrame | null}; groom?: PreviewHairConfig | null},
  samples: PreviewHairSample[],
  layouts: readonly PreviewLayout[],
  fps: number,
  progress: (fraction: number) => void,
): void {
  if (!groom) return
  const advance = previewHair(body, model.head, groom, fps)
  const warm = Math.min(8, samples.length)
  for (let i = -warm; i < samples.length; i++) {
    const sample = samples[(i + samples.length) % samples.length]
    const {positions, joints} = sample
    // `joinSections` / `loadPreview` assigns a numeric layout `id` before hair fitting runs.
    const layers = layouts[sample.id!].meshes.map(({index}, j) => ({positions: positions[6 + j], index}))
    const frame = {positions: positions[0].subarray(0, body.anchor.length), joints, head: {anchor: positions[1]}}
    const motion = advance(frame, i / fps, layers)
    if (i < 0) continue
    sample.motion = motion
    if (groom.rig) {
      sample.support = advance.support()
      sample.fan = advance.fan!()
    }
    if (!groom.rig && groom.fibers) {
      sample.contact = advance.contacts(groom.fibers)
      sample.contactSize = Math.ceil((groom.fibers.ids.length * N) / 1024) * 4096
    }
    progress((i + 1) / samples.length)
  }
  if (groom.rig) smoothLockSeam(samples as LockSeamSample[])
}

// The last and first keys can differ substantially even after the cloth
// crossfade. Project the actual in-between poses once when opening a loop,
// including cached loops, so fibers can't cut across a raised collar.
export function fitLoopJoin(
  {body, groom}: {body: PreviewHairBody; groom?: PreviewHairConfig | null},
  samples: PreviewHairSample[],
  layouts: readonly PreviewLayout[],
  stride: number,
): void {
  const a = samples.at(-1),
    b = samples[0]
  if (!groom?.fibers || !a?.contact || a.id !== b.id || stride < 2) return
  const parent = new Object3D(),
    follow = follower(body.anchor, parent)
  const initial = new Uint8Array(a.contactSize!)
  a.joinContacts = []
  for (let k = 1; k < stride; k++) {
    const t = k / stride
    const mix = (p: Float32Array, q: Float32Array) => p.map((v, i) => v + (q[i] - v) * t)
    const positions = a.positions.map((p, i) => mix(p, b.positions[i]))
    follow(positions[0], positions[1])
    // `joinSections` / `loadPreview` assigns a numeric layout `id` before hair fitting runs.
    const layers = layouts[a.id!].meshes.map(({index}, i) => ({positions: positions[6 + i], index}))
    const field = contactField(
      [
        {positions: positions[0].subarray(0, body.anchor.length), index: body.triangles, anchor: body.anchor},
        ...layers,
      ],
      parent.matrix.invert(),
    )
    blendContacts(initial, a.contact, b.contact!, t)
    a.joinContacts[k] = followerContacts(
      groom.fibers as Parameters<typeof followerContacts>[0],
      mix(a.motion!, b.motion!),
      field,
      initial,
    )
  }
}
