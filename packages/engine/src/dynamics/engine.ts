import {Quaternion, Vector3, Matrix4} from 'three'
import {normals} from '../math/mesh.ts'
import {at, clamp, smooth, zone, handContact} from './contact.ts'
import {airToes} from './air-toes.ts'
import {createPressure} from './pressure.ts'
import type {EpicFrame} from '../types/frame.ts'
import type {DynamicsProfile} from '../types/state.ts'
import type {
  DynamicsBody,
  DynamicsHistory,
  DynamicsIds,
  DynamicsLeg,
  DynamicsInput,
  DynamicsRegions,
  DynamicsSource,
  DynamicsTools,
  DynamicsZone,
  HandContact,
} from '../types/posing.ts'

export const defaults: DynamicsProfile = {
  weight: 100,
  lateral: 0,
  forward: 0,
  gravity: 100,
  softness: 100,
  joints: 100,
  spread: 100,
  elasticity: 100,
  inertia: 65,
  damping: 70,
  friction: 70,
  feet: 100,
  legs: 100,
  torso: 100,
  arms: 100,
  hands: 100,
  self: true,
  cuffs: true,
}
export function profile(source?: DynamicsInput): DynamicsProfile {
  const out: DynamicsProfile & Record<string, number | boolean> = {...defaults}
  for (const [k, v] of Object.entries(out)) {
    const n = source?.[k as keyof DynamicsProfile]
    if (typeof v === 'boolean') {
      if (typeof n === 'boolean') out[k] = n
    } else if (Number.isFinite(n))
      out[k] = clamp(n as number, ['lateral', 'forward'].includes(k) ? -100 : 0, k === 'weight' ? 300 : 200)
  }
  return out
}
const toes = ['bigtoe', 'indextoe', 'middletoe', 'ringtoe', 'littletoe']
const yAxis = new Vector3(0, 1, 0)
const zAxis = new Vector3(0, 0, 1)
const vec = () => new Vector3()
const sideNames = ['l', 'r']
const minimum = (p: ArrayLike<number>, list: number[]) => {
  let h = Infinity
  for (const i of list) h = Math.min(h, p[i * 3 + 1])
  return h
}
const matrix = (q: Quaternion, p: Vector3, t: Vector3) =>
  new Matrix4().makeRotationFromQuaternion(q).setPosition(t.clone().sub(p.clone().applyQuaternion(q)))

/** One instance owns all scratch buffers and motion history for a fitted character.
 * Outputs last until the next step. Authored arrays are never overwritten.
 */
export function createDynamics(body: DynamicsBody, model: EpicFrame) {
  const {jointNames: names, parents, anchor, triangles} = body
  const {offsets, jointIds, weights} = model.skin
  const ids = Object.fromEntries(names.map((n, i) => [n, i])) as DynamicsIds
  const regions: DynamicsRegions = {legs: [], arms: [], torso: [], feet: [], hands: []}
  const size = anchor.length,
    pressure = new Float32Array(size / 3)
  const out = {
    positions: new Float32Array(size),
    normals: new Float32Array(size),
    joints: model.joints.slice(),
    rotations: model.rotations.slice(),
  }
  const legs = sideNames.map((s, i): DynamicsLeg => ({
    s,
    sign: i ? -1 : 1,
    points: [],
    pads: Array.from({length: 5}, () => []),
    a: ids['thigh_' + s] as number,
    b: ids['calf_' + s] as number,
    c: ids['foot_' + s] as number,
    ball: ids['ball_' + s] as number,
  }))
  ids.side = []
  ids.digit = []
  ids.zone = []
  for (let i = 0; i < size / 3; i++) {
    const n = names[jointIds[offsets[i]]],
      side = anchor[3 * i] > 0 ? 0 : 1,
      leg = legs[side]
    ids.side.push(leg.s)
    ids.digit.push(n.split('_')[0])
    const foot = anchor[3 * i + 1] < 0.132
    ids.zone.push(foot ? 'feet' : zone(n))
    regions[ids.zone[i]].push(i)
    if (foot) {
      leg.points.push(i)
      const toe = toes.indexOf(n.split('_')[0])
      if (toe >= 0) leg.pads[toe].push(i)
    }
  }
  const relax = airToes(body, model)
  const solvePressure = createPressure(body, ids, regions, model)
  const matrices = names.map(() => new Matrix4()),
    turns = names.map(() => new Quaternion())
  const joints = out.joints,
    p = out.positions,
    tmp = vec(),
    v = vec(),
    q = new Quaternion()
  // Corner-case arm/torso proximity is fairly common on a relaxed stance.
  // Select heel witnesses once in material coordinates, never in world Z.
  for (const l of legs) {
    const heel = at(model.restJoints, l.c),
      axis = at(model.restJoints, l.ball).sub(heel).normalize()
    l.heel = l.points.filter(
      i =>
        v
          .fromArray(model.restPositions, i * 3)
          .sub(heel)
          .dot(axis) < 0.05,
    )
  }
  let history: DynamicsHistory | null | undefined
  function reset() {
    history = null
    solvePressure.reset()
  }
  // Outside the dynamics lab, only apply the worn garment's contact.
  // Editing a cuff must not run leg IK, move the character or change rig data.
  function garments(source: DynamicsSource, input: DynamicsInput = {}, tools: DynamicsTools = {}): DynamicsSource {
    if ((!tools.garments?.length && !tools.patches?.length && !solvePressure.retained()) || source.baked) {
      solvePressure.reset()
      return source
    }
    const s = profile(input),
      softness = (k: DynamicsZone) => s.softness * s[k] * 0.0001
    const frame = {...source, positions: p, normals: out.normals}
    p.set(source.positions)
    out.normals.set(source.normals)
    pressure.fill(0)
    const {garments, patches, activeSources, contactAt, contactTime, elasticEdges} = tools
    solvePressure(
      frame,
      {
        garments,
        patches,
        activeSources,
        contactAt,
        contactTime,
        elasticEdges,
        damping: s.damping,
        elasticity: s.elasticity,
      },
      softness,
      pressure,
    )
    if (!frame.garmentPressure) return source
    return frame
  }
  function step(
    source: DynamicsSource,
    input: DynamicsInput = {},
    tools: DynamicsTools = {},
    time = 0,
  ): DynamicsSource {
    if (source.baked) {
      reset()
      return source
    }
    if (relax) source = relax(source)
    const s = profile(input)
    const frame = {...source, ...out, localTRS: null, skinMatrices: null}
    const src = source.positions,
      j = source.joints
    const softness = (k: DynamicsZone) => s.softness * s[k] * 0.0001
    pressure.fill(0)
    const h = legs.map(l => minimum(src, l.points)),
      floor = Math.min(...h)
    // Preserve flight. Only a sole close to the support plane can acquire a plant.
    const adjust =
      source.planted || floor < 0 ? -floor : floor < 0.016 ? -floor * (1 - smooth((floor - 0.005) / 0.011)) : 0
    // Both feet stay down in a standing routine. Centre the retargeted
    // stance and account for the fitted soles' different rest heights.
    const standing = source.stance != null
    const contact = h.map(y => (standing ? 1 : 1 - smooth((y + adjust - 0.001) / 0.014)))
    // Optional toe-led variation of a planted dance. Project the right
    // forefoot toward the floor, preserving the recorded horizontal path.
    // A lifted leg touches lightly instead of acquiring full support.
    const brush = !!(source.rightToe && source.planted && !standing)
    const lift = brush ? Math.max(0, h[1] + adjust) : 0
    const pitch = brush ? Math.min(0.61, 0.038 + lift * 4.6) : 0
    if (brush) contact[1] = Math.max(contact[1], 0.15)
    const total = s.weight * s.gravity * 0.0001
    const left = at(j, legs[0].c),
      right = at(j, legs[1].c)
    const across = left.clone().sub(right)
    across.y = 0
    const pivot = at(j, ids.pelvis),
      mid = left.clone().lerp(right, 0.5)
    const centre = standing ? -mid.x : 0
    const travel = standing ? source.stance! * across.x * 0.32 : 0
    const hip = pivot.clone()
    hip.x += travel
    mid.x += centre
    const balance = clamp(
      0.5 +
        ((standing ? 1 : 0.6) * hip.clone().sub(mid).dot(across)) / Math.max(0.015, across.lengthSq()) +
        s.lateral * 0.005,
      0.01,
      0.99,
    )
    const support = contact.map((x, i) => x * (i ? 1 - balance : balance))
    const den = support[0] + support[1]
    const loads = support.map((x, i) => {
      let load = tools.override?.[i] ?? ((2 * x) / Math.max(0.001, den)) * Math.max(...contact)
      // A keyed correction has a compact support. Editing one plant never
      // holds an override across the rest of the take.
      let distance = Infinity,
        closest!: number
      for (const key of tools.keys || []) {
        const gap = Math.abs(time - key.time)
        if (key.loads[i] != null && gap < distance) {
          closest = key.loads[i]
          distance = gap
        }
      }
      if (distance < 0.18) load += (closest - load) * smooth(1 - distance / 0.18)
      return total * load * contact[i]
    })
    const strength = s.joints * 0.01,
      planted = Math.max(...contact)
    const push = vec()
      .set(s.lateral * 0.00052, 0, s.forward * 0.00047)
      .multiplyScalar(strength * planted * clamp(total))
    const compressionFor = (load: number) => Math.min(0.009, 0.0055 * Math.log1p(load) * softness('feet'))
    const rise = (Math.max(...loads.map(compressionFor)) + 0.00145 * Math.log1p(total)) * strength * planted
    const shift = push.clone().add(new Vector3(0, adjust - rise, 0))
    const roll = standing ? new Quaternion().setFromAxisAngle(zAxis, source.stance! * 0.065) : null
    if (brush) {
      const l = legs[1],
        a = at(j, l.a),
        b = at(j, l.b),
        c = at(j, l.c)
      const axis = at(j, l.ball).sub(c)
      axis.y = 0
      axis.normalize()
      const q = new Quaternion().setFromAxisAngle(vec().crossVectors(yAxis, axis), pitch)
      let lowest = Infinity
      for (const k of l.points)
        lowest = Math.min(
          lowest,
          tmp
            .fromArray(src, 3 * k)
            .sub(c)
            .applyQuaternion(q).y + c.y,
        )
      l.brushY = -lowest
      // Lower the pelvis only if the new ankle target would overextend
      // the leg. The other leg keeps its independent ankle target.
      const reach = a.distanceTo(b) + b.distanceTo(c) - 0.001
      const dx = a.x + shift.x - c.x,
        dz = a.z + shift.z - c.z
      shift.y = Math.min(
        shift.y,
        c.y + l.brushY - 0.004 + Math.sqrt(Math.max(0, reach * reach - dx * dx - dz * dz)) - a.y,
      )
    }
    if (standing) {
      shift.x += travel
      // Lower the hips just enough to reach the far ankle, retaining a
      // small bend so the knee pole stays stable through the transfer.
      for (const [i, l] of legs.entries()) {
        const a = at(j, l.a),
          b = at(j, l.b),
          c = at(j, l.c)
        const reach = a.distanceTo(b) + b.distanceTo(c) - 0.001
        a.sub(pivot).applyQuaternion(roll!).add(pivot)
        const dx = a.x + shift.x - c.x - centre,
          dz = a.z + shift.z - c.z
        const height = Math.sqrt(Math.max(0, reach * reach - dx * dx - dz * dz))
        shift.y = Math.min(shift.y, c.y - h[i] - compressionFor(loads[i]) * clamp(strength) + height - a.y)
      }
    }
    const dt = history ? time - history.t : 0,
      continuous = dt > 0 && dt <= 0.12
    const next: DynamicsHistory = {t: time, hip, vel: vec(), offset: vec(), speed: vec(), feet: []}
    if (continuous) {
      next.vel.subVectors(hip, history!.hip).divideScalar(dt).clampLength(0, 4)
      const accel = history!.moving ? next.vel.clone().sub(history!.vel).divideScalar(dt).clampLength(0, 48) : vec()
      next.moving = true
      next.offset.copy(history!.offset)
      next.speed.copy(history!.speed)
      const steps = Math.ceil(dt * 180),
        tick = dt / steps
      for (let i = 0; i < steps; i++) {
        next.speed
          .addScaledVector(accel, -s.inertia * 0.003 * tick)
          .addScaledVector(next.offset, -(180 + 6.1 * s.elasticity) * tick)
          .multiplyScalar(Math.exp(-tick * (6 + s.damping * 0.39)))
        next.offset.addScaledVector(next.speed, tick).clampLength(0, 0.014)
      }
    }
    const specific = new Set()
    function set(i: number, rotation: Quaternion, from: Vector3, to: Vector3): void {
      specific.add(i)
      turns[i].copy(rotation)
      matrices[i].copy(matrix(rotation, from, to))
    }
    set(0, new Quaternion(), vec(), shift)
    if (standing) {
      // Lift the supporting hip and let the shoulders counterbalance it.
      set(ids.pelvis, roll!, pivot, pivot.clone().add(shift))
      const spine = at(j, ids.spine_01)
      const counter = new Quaternion().setFromAxisAngle(zAxis, -source.stance! * 0.027)
      set(ids.spine_01, counter, spine, spine.clone().applyMatrix4(matrices[ids.pelvis]))
    }
    for (const [side, l] of legs.entries()) {
      const load = loads[side],
        a = at(j, l.a),
        b = at(j, l.b),
        c = at(j, l.c),
        ball = at(j, l.ball)
      const compression = compressionFor(load)
      const brushing = brush && side === 1
      const floorOffset = brushing ? l.brushY! - 0.0025 : standing ? -h[side] : adjust
      const target = c.clone().addScaledVector(yAxis, floorOffset - compression * clamp(strength))
      target.x += centre
      const drag = clamp(s.friction * 0.01) * contact[side] * clamp(load * 2)
      if (!standing) target.addScaledVector(push, 1 - drag)
      const anchor = ball.clone().sub(c)
      anchor.y = 0
      const axis = anchor.normalize(),
        lateral = vec().crossVectors(yAxis, axis)
      const heel = minimum(src, l.heel!)
      const toeY = l.pads.map(pad => minimum(src, pad))
      const pointAngle = brushing ? pitch : 0
      if (brushing) {
        const rotation = new Quaternion().setFromAxisAngle(lateral, pitch)
        for (const [i, pad] of l.pads.entries()) {
          toeY[i] = Infinity
          for (const k of pad)
            toeY[i] = Math.min(
              toeY[i],
              tmp
                .fromArray(src, 3 * k)
                .sub(c)
                .applyQuaternion(rotation).y + c.y,
            )
        }
      }
      const padLoad = toeY.map(
        x =>
          (brushing ? Math.max(0.24, load) : load) *
          (1 - smooth((x + floorOffset - compression - 0.0005) / 0.012)) *
          clamp(1 + s.forward * 0.007, 0, 2),
      )
      const footPoint = c.clone().lerp(ball, clamp(0.5 + (heel - Math.min(...toeY)) * 12 + s.forward * 0.004))
      footPoint.x += centre
      const prev = history?.feet[side]
      const lock = vec()
      if (strength > 0 && continuous && prev && prev.load > 0.1 && load > 0.1) {
        lock.subVectors(prev.at, footPoint)
        lock.y = 0
        lock.multiplyScalar(drag * (1 - smooth((lock.length() - 0.01) / 0.035))).clampLength(0, 0.018)
        target.add(lock)
      }
      const strain = Math.log1p(load)
      const response = continuous ? 1 - Math.exp(-dt * (8 + s.elasticity * 0.08)) : 1
      const tissue = strain + ((prev?.tissue ?? strain) - strain) * (1 - response)
      next.feet.push({at: footPoint.add(lock), load, tissue})
      // Two-link IK with the authored knee pole. Rotate each subtree around
      // its original pivot and transfer the change with the fitted skin weights.
      const upper = a.distanceTo(b),
        lower = b.distanceTo(c)
      const start = standing ? a.clone().applyMatrix4(matrices[ids.pelvis]) : a.clone().add(shift)
      const line = target.clone().sub(start),
        dist = clamp(line.length(), Math.abs(upper - lower) + 1e-6, upper + lower)
      line.normalize()
      target.copy(start).addScaledVector(line, dist)
      const originalLine = c.clone().sub(a).normalize()
      const pole = b.clone().sub(a)
      pole.addScaledVector(originalLine, -pole.dot(originalLine))
      // Continuous pole at full extension, weighted toward the foot direction.
      pole.addScaledVector(axis, 0.008 * clamp(rise * 800) * (1 - smooth(pole.length() / 0.018)))
      pole.addScaledVector(line, -pole.dot(line)).normalize()
      const along = (upper * upper - lower * lower + dist * dist) / (2 * dist)
      const knee = start
        .clone()
        .addScaledVector(line, along)
        .addScaledVector(pole, Math.sqrt(Math.max(0, upper * upper - along * along)))
      const align = (x: Vector3, y: Vector3) => new Quaternion().setFromUnitVectors(x.normalize(), y.normalize())
      set(l.a, align(b.clone().sub(a), knee.clone().sub(start)), a, start)
      set(l.b, align(c.clone().sub(b), target.clone().sub(knee)), b, knee)
      const tilt = new Quaternion().setFromAxisAngle(lateral, pointAngle + 0.00022 * s.forward * clamp(load) * strength)
      set(l.c, tilt, c, target)
      const shared = Math.max(...padLoad)
      for (let i = 0; i < 5; i++) {
        const id = ids[toes[i] + '_01_' + l.s] as number,
          base = at(j, id),
          atTarget = base.clone().applyMatrix4(matrices[l.c])
        const near = ((padLoad[i - 1] ?? padLoad[i]) + (padLoad[i + 1] ?? padLoad[i])) / 2
        const force = 0.6 * padLoad[i] + 0.2 * near + 0.2 * shared
        const fan =
          l.sign *
          [-0.024, -0.011, 0, 0.014, 0.038][i] *
          s.spread *
          0.01 *
          strength *
          clamp(Math.log1p(force) * 1.5, 0, 2)
        const extend =
          (clamp(compression * 5 * padLoad[i], 0, 0.063) + (brushing ? 0.072 * clamp(force * 4) : 0)) * strength
        const turn = new Quaternion()
          .setFromAxisAngle(yAxis, fan)
          .multiply(tilt)
          .multiply(q.setFromAxisAngle(lateral, -extend))
        set(id, turn, base, atTarget)
      }
      l.state = {padLoad, compression, load, axis, lateral, heel, center: target, slip: lock.length()}
    }
    for (let i = 0; i < names.length; i++) {
      if (!specific.has(i)) {
        matrices[i].copy(matrices[parents[i]])
        turns[i].copy(turns[parents[i]])
      }
      tmp
        .fromArray(j, 3 * i)
        .applyMatrix4(matrices[i])
        .toArray(joints, 3 * i)
      q.fromArray(source.rotations, 4 * i)
        .premultiply(turns[i])
        .normalize()
        .toArray(frame.rotations, 4 * i)
    }
    for (let i = 0, k = 0; k < size; i++, k += 3) {
      const x = src[k],
        y = src[k + 1],
        z = src[k + 2]
      let u = 0,
        v = 0,
        w = 0
      for (let a = offsets[i]; a < offsets[i + 1]; a++) {
        const m = matrices[jointIds[a]].elements,
          wgt = weights[a]
        u += wgt * (m[0] * x + m[4] * y + m[8] * z + m[12])
        v += wgt * (m[1] * x + m[5] * y + m[9] * z + m[13])
        w += wgt * (m[2] * x + m[6] * y + m[10] * z + m[14])
      }
      p[k] = u
      p[k + 1] = v
      p[k + 2] = w
    }
    const legSoftness = softness('legs')
    for (const region of ['legs', 'torso', 'arms', 'hands'] as DynamicsZone[]) {
      const coeff = softness(region)
      for (const i of regions[region]) {
        const k = i * 3
        const mask =
          body.regions.thigh[i] +
          0.55 * body.regions.calf[i] +
          0.7 * body.regions.bicep[i] +
          0.55 * body.regions.gluteus[i]
        const lag = clamp(mask) * coeff
        p[k] += lag * (next.offset.x + (tools.impulse?.x || 0))
        p[k + 1] += lag * (next.offset.y + (tools.impulse?.y || 0))
        p[k + 2] += lag * (next.offset.z + (tools.impulse?.z || 0))
        // Loaded tissue settles and broadens. Blend across the midline
        // so the two hips remain continuous under asymmetric support.
        const lower = body.regions.thigh[i] + 0.55 * body.regions.calf[i] + 0.8 * body.regions.gluteus[i]
        if (lower > 0) {
          const left = smooth(0.5 + anchor[k] / 0.09)
          const amount = clamp(lower) * legSoftness * (left * next.feet[0].tissue + (1 - left) * next.feet[1].tissue)
          p[k] += 0.003 * amount * source.normals[k]
          p[k + 1] -= 0.004 * amount
          p[k + 2] += 0.003 * amount * source.normals[k + 2]
        }
      }
    }
    const touch: HandContact =
      s.self && s.softness > 0 ? handContact(frame, regions, ids, softness('hands'), pressure) : {count: 0}
    for (const leg of legs) {
      const {compression, load, center, axis, lateral} = leg.state!
      const floor = minimum(p, leg.points)
      // Remove residual error from the blended ankle weights and the toe
      // extension. Fade through the calf, leaving hip and knee untouched.
      if (brush && leg === legs[1]) {
        const delta = clamp(-floor - 0.00065, -0.014, 0.014)
        for (const i of regions.legs)
          if (ids.side[i] === 'r') p[3 * i + 1] += delta * smooth((0.36 - anchor[3 * i + 1]) / 0.22)
        for (const i of leg.points) p[3 * i + 1] += delta
        for (let i = 0; i < names.length; i++) if (/^(foot|ball|.*toe)_.*r$/.test(names[i])) joints[3 * i + 1] += delta
      }
      let area = 0
      for (const i of leg.points) {
        const k = 3 * i
        v.fromArray(p, k).sub(center)
        const r = v.dot(lateral),
          forward = v.dot(axis)
        const pad = smooth(1 - (p[k + 1] - floor) / 0.044)
        const arch = smooth((forward - 0.025) / 0.06) * (1 - smooth((forward - 0.085) / 0.06))
        const bulge = compression * pad * clamp(r / 0.045, -1, 1) * (0.54 - 0.18 * arch)
        p[k + 1] -= compression * (1 - clamp(strength)) * pad
        p[k] += lateral.x * bulge
        p[k + 2] += lateral.z * bulge
        p[k + 1] -= arch * pad * compression * 0.5
        if (p[k + 1] < 0.002 && load > 0.01) {
          pressure[i] = Math.max(pressure[i], clamp((0.002 - p[k + 1]) / 0.005) * clamp(load))
          area++
        }
        if (p[k + 1] < 0) p[k + 1] = 0
      }
      leg.state!.contactSamples = area
    }
    history = next
    normals(p, triangles, out.normals)
    const {bands, probe} = solvePressure(
      frame,
      {...tools, cuff: s.cuffs ? tools.cuff : null, damping: s.damping, elasticity: s.elasticity},
      softness,
      pressure,
    )
    frame.dynamics = {loads, pressure, bands, probe, touch, feet: legs.map(l => l.state), shift}
    return frame
  }
  // History objects are replaced on step. No previous entry is mutated.
  return {
    step,
    reset,
    garments,
    recovering: solvePressure.recovering,
    clearGarments: solvePressure.reset,
    retained: solvePressure.retained,
    ids,
    regions,
    snapshot: () => history,
    restore: (state: DynamicsHistory | null | undefined) => {
      history = state
    },
  }
}
