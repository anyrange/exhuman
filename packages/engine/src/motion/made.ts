// Clips made from poses. Each key is solved like a still pose on the fitted body; between keys the
// joints follow smooth curves, and the legs are solved again so that a standing foot stays where it is.
import {Euler, Quaternion, Vector3} from 'three'
import type {ClipKey, ClipRecipe} from '@exhuman/contracts'
import {activeDetail} from '../epic/breasts.ts'
import {stanceSolver} from '../epic/stance.ts'
import {digitAngles} from '../extremities/angles.ts'
import {digitControls, digitPresets} from '../extremities/controls.ts'
import {allExpressionPresets} from '../head/catalog.ts'
import {eyeChannels, eyeMotion} from '../portrait/eye-motion.ts'
import {createPoser} from '../posing/index.ts'
import type {EpicEngine} from '../types/engine.ts'
import type {EpicPoser} from '../types/epic.ts'
import type {RestShape} from '../types/frame.ts'
import type {FaceShape} from '../types/head.ts'
import type {PlayableClip} from '../types/motion.ts'
import type {Digits, DigitSide, EditorState, JointAngles, Vec3} from '../types/state.ts'
import {curve, looped, turns, type Curve} from './curves.ts'

export const madeFps = 30
const sides = ['left', 'right'] as const
type Side = (typeof sides)[number]
const suffix = {left: '_l', right: '_r'}
const rad = Math.PI / 180

/** One key with everything the keys before it left standing. */
export interface FullKey {
  time: number
  pose: string
  amount: number
  joints: JointAngles
  hands: Record<Side, Record<string, number>>
  expression: Record<string, number>
  /** Metres. */
  move: Vec3
  lifted: Record<Side, boolean>
  heel: Record<Side, number>
}

const openHand = Object.fromEntries(
  digitControls.filter(({area, kind}) => area === 'Hands' && kind === 'pose').map(({id}) => [id, 0]),
)

/** Resolve sparse keys. A key starts from the one before it; naming a pose starts the body afresh. */
export function fullKeys(keys: readonly ClipKey[], base: Pick<EditorState, 'pose' | 'amount' | 'angles'>): FullKey[] {
  let last: FullKey = {
    time: 0,
    pose: base.pose,
    amount: base.amount,
    joints: {...base.angles},
    hands: {left: {}, right: {}},
    expression: {},
    move: [0, 0, 0],
    lifted: {left: false, right: false},
    heel: {left: 0, right: 0},
  }
  return keys.map(key => {
    const next = structuredClone(last)
    next.time = key.time
    if (key.pose !== undefined) {
      next.pose = key.pose
      next.amount = 100
      next.joints = {}
      next.hands = {left: {}, right: {}}
      next.move = [0, 0, 0]
      next.lifted = {left: false, right: false}
      next.heel = {left: 0, right: 0}
    }
    if (key.amount !== undefined) next.amount = key.amount
    for (const [joint, angles] of Object.entries(key.joints ?? {})) next.joints[joint] = [...angles]
    for (const side of sides) {
      const hand = key.hands?.[side] ?? key.hands?.both
      if (typeof hand === 'string')
        next.hands[side] = {...openHand, ...digitPresets[hand as keyof typeof digitPresets].values}
      else Object.assign(next.hands[side], hand)
      if (key.heel?.[side] !== undefined) next.heel[side] = key.heel[side]
      if (key.lift !== undefined) next.lifted[side] = key.lift === 'both' || key.lift === side
    }
    if (typeof key.expression === 'string') next.expression = {...allExpressionPresets[key.expression]?.values}
    else Object.assign(next.expression, key.expression)
    if (key.gaze) Object.assign(next.expression, {lookX: key.gaze[0], lookY: key.gaze[1]})
    if (key.move) next.move = [key.move[0] / 100, key.move[1] / 100, key.move[2] / 100]
    last = next
    return next
  })
}

const vec = (a: ArrayLike<number>, i: number) => new Vector3().fromArray(a, 3 * i)
const quat = (a: ArrayLike<number>, i: number) => new Quaternion().fromArray(a, 4 * i).normalize()

/** The rest skeleton as local transforms, and the soles as rigid points under ankle and toes. */
function skeletonOf(body: Pick<EpicEngine, 'jointNames' | 'parents' | 'anchor'>, rest: RestShape) {
  const names = body.jointNames,
    index = new Map(names.map((name, i) => [name, i]))
  const joint = (name: string) => index.get(name)!
  const offsets = names.map((_, i) => {
    const p = body.parents[i]
    return p < 0
      ? vec(rest.joints, i)
      : vec(rest.joints, i).sub(vec(rest.joints, p)).applyQuaternion(quat(rest.rotations, p).invert())
  })
  const binds = names.map((_, i) => {
    const p = body.parents[i]
    return p < 0 ? quat(rest.rotations, i) : quat(rest.rotations, p).invert().multiply(quat(rest.rotations, i))
  })
  const legs = sides.map(side => {
    const [thigh, calf, foot, ball] = ['thigh', 'calf', 'foot', 'ball'].map(name => joint(name + suffix[side]))
    const ankle = vec(rest.joints, foot),
      toe = vec(rest.joints, ball),
      footTurn = quat(rest.rotations, foot).invert(),
      toeTurn = quat(rest.rotations, ball).invert()
    const heelSole: Vector3[] = [],
      toeSole: Vector3[] = []
    let back = ankle.clone()
    for (let i = 0; i < body.anchor.length / 3; i++) {
      if (body.anchor[3 * i + 1] > 0.05 || body.anchor[3 * i] > 0 !== (side === 'left')) continue
      const p = vec(rest.positions, i)
      if (p.z < back.z && body.anchor[3 * i + 1] < 0.012) back = p.clone()
      if (p.z > toe.z) toeSole.push(p.sub(toe).applyQuaternion(toeTurn))
      else heelSole.push(p.sub(ankle).applyQuaternion(footTurn))
    }
    return {
      side,
      thigh,
      calf,
      foot,
      ball,
      heelSole,
      toeSole,
      heel: back.sub(ankle).applyQuaternion(footTurn),
      upper: vec(rest.joints, thigh).distanceTo(vec(rest.joints, calf)),
      lower: vec(rest.joints, calf).distanceTo(ankle),
    }
  })
  // Parents come before their children in the list of joints.
  const chain = new Set<number>()
  for (const {ball} of legs) for (let i = ball; i >= 0; i = body.parents[i]) chain.add(i)
  return {names, parents: body.parents, offsets, binds, legs, joint, chain: [...chain].sort((a, b) => a - b)}
}
type Skeleton = ReturnType<typeof skeletonOf>
type Leg = Skeleton['legs'][number]

/** The lowest point of a sole, relative to the ankle, for a turned foot and turned toes. */
function soleLow(leg: Leg, toeOffset: Vector3, foot: Quaternion, toes: Quaternion): number {
  const v = new Vector3()
  let low = Infinity
  for (const p of leg.heelSole) low = Math.min(low, v.copy(p).applyQuaternion(foot).y)
  const hinge = v.copy(toeOffset).applyQuaternion(foot).y
  for (const p of leg.toeSole) low = Math.min(low, v.copy(p).applyQuaternion(toes).y + hinge)
  return low
}

/** The foot of a leg turned about its own side axis: up on the toes, or back on the heel when negative. */
function pitched(foot: Quaternion, toe: Vector3, degrees: number): Quaternion {
  const ahead = toe.clone().applyQuaternion(foot).setY(0).normalize()
  const axis = new Vector3(0, 1, 0).cross(ahead)
  return new Quaternion().setFromAxisAngle(axis, degrees * rad).multiply(foot)
}

interface SolvedKey {
  euler: Float64Array
  joints: Float32Array
  rotations: Float32Array
}

interface Step {
  /** Pelvis in the world, metres. */
  pelvis: Vector3
  feet: {
    planted: boolean
    /** Where the ankle of the flat foot is over the floor. */
    ankle: Vector3
    foot: Quaternion
    toes: Quaternion
    heel: number
    clearance: number
    pole: Vector3
  }[]
}

/** Follow the feet through the keys: a foot that stays down keeps its place, and the body moves over it. */
function stand(
  skeleton: Skeleton,
  keys: FullKey[],
  solved: SolvedKey[],
  flat: SolvedKey[],
  loop: boolean,
  seconds: number,
) {
  const steps: Step[] = [],
    travel = new Vector3(),
    offset = new Vector3()
  const pelvis = skeleton.joint('pelvis')
  const count = keys.length + (loop ? 1 : 0)
  for (let n = 0; n < count; n++) {
    const k = n % keys.length,
      key = keys[k],
      pose = solved[k],
      still = flat[k],
      last = steps[n - 1]
    const own = skeleton.legs.map((leg, i) => {
      const planted = !key.lifted[leg.side]
      const toe = skeleton.offsets[leg.ball]
      const foot = quat(planted ? still.rotations : pose.rotations, leg.foot),
        toes = quat(planted ? still.rotations : pose.rotations, leg.ball)
      const heel = planted ? key.heel[leg.side] : 0
      // A foot that stays down keeps its direction too.
      if (planted && last?.feet[i].planted) {
        foot.copy(last.feet[i].foot)
        toes.copy(last.feet[i].toes)
      }
      const turned = pitched(foot, toe, heel)
      const low = soleLow(leg, toe, turned, heel > 0 ? toes : pitched(toes, toe, heel))
      const hip = vec(pose.joints, leg.thigh),
        knee = vec(pose.joints, leg.calf),
        ankle = vec(pose.joints, leg.foot)
      const line = ankle.clone().sub(hip).normalize()
      const pole = knee.sub(hip)
      pole.addScaledVector(line, -pole.dot(line))
      const ahead = toe.clone().applyQuaternion(quat(pose.rotations, leg.foot)).setY(0).normalize()
      // A straight knee bends the way its foot points.
      pole.addScaledVector(ahead, Math.max(0, 0.03 - pole.length())).normalize()
      return {planted, foot, toes, heel, low, ankle, pole}
    })
    const down = own.filter(({planted}) => planted)
    // The shortest standing leg sets the height of the hips, so that every other one can reach the floor.
    const drop = down.length ? Math.max(...down.map(({ankle, low}) => ankle.y + low)) : 0
    const held = own.flatMap((foot, i) => (foot.planted && last?.feet[i].planted ? [i] : []))
    if (held.length) {
      offset.set(0, 0, 0)
      for (const i of held) offset.add(last.feet[i].ankle).sub(own[i].ankle)
      offset.divideScalar(held.length).setY(0)
    }
    const [x, y, z] = key.move
    steps.push({
      pelvis: vec(pose.joints, pelvis)
        .add(offset)
        .add(new Vector3(x, y - drop, z)),
      feet: own.map(({planted, foot, toes, heel, low, ankle, pole}, i) => {
        const at = held.includes(i) ? last.feet[i].ankle.clone() : ankle.clone().add(offset).setY(0)
        const free = !down.length ? y : 0
        if (!planted && !down.length) at.add(new Vector3(x, 0, z))
        return {
          planted,
          ankle: at,
          foot,
          toes,
          heel,
          clearance: planted ? 0 : Math.max(0, ankle.y + low - drop + free),
          pole,
        }
      }),
    })
  }
  if (loop) {
    const end = steps.pop()!
    const shared = end.feet.flatMap(({ankle}, i) =>
      end.feet[i].planted && steps[0].feet[i].planted ? [ankle.clone().sub(steps[0].feet[i].ankle)] : [],
    )
    if (shared.length)
      travel.copy(shared.reduce((sum, v) => sum.add(v), new Vector3()).divideScalar(shared.length)).setY(0)
    else travel.copy(end.pelvis).sub(steps[0].pelvis).setY(0)
    if (travel.length() < 1e-4) travel.set(0, 0, 0)
    else {
      // A walk on the spot keeps its hips over the origin, on average.
      const middle = new Vector3()
      for (const [k, {pelvis}] of steps.entries())
        middle.add(pelvis).addScaledVector(travel, -(keys[k].time - keys[0].time) / seconds)
      middle.divideScalar(steps.length).setY(0)
      for (const step of steps)
        for (const point of [step.pelvis, ...step.feet.map(({ankle}) => ankle)]) point.sub(middle)
    }
  } else travel.copy(steps.at(-1)!.pelvis).sub(steps[0].pelvis).setY(0)
  return {steps, travel}
}

/** Channels of the poser for any time of a clip, on one fitted body. */
function bindMade(recipe: ClipRecipe, state: EditorState, body: EpicEngine, rest: RestShape) {
  const {loop, seconds} = recipe,
    length = loop ? seconds : null
  const keys = fullKeys(recipe.keys, state),
    times = keys.map(({time}) => time)
  const skeleton = skeletonOf(body, rest)
  const pose = stanceSolver(body, createPoser(body) as EpicPoser)
  const options = {correctives: state.correctives, detail: activeDetail(state), ground: true}
  const solve = ({pose: id, amount, joints}: FullKey, digits: Digits): SolvedKey => {
    const angles = digitAngles(digits, joints, id, amount / 100)
    const out = pose(rest, id, {...options, amount: amount / 100, angles})
    return {
      euler: Float64Array.from(out.poseEuler!),
      joints: out.joints.slice(),
      rotations: out.rotations.slice(),
    }
  }
  const digitsOf = ({hands}: FullKey): Digits => {
    const digits = structuredClone(state.digits)
    for (const side of sides) digits[side] = {...digits[side], ...hands[side]} as DigitSide
    return digits
  }
  const presets = new Map<string, SolvedKey>()
  const flat = keys.map(key => {
    const id = key.pose + ' ' + key.amount
    if (!presets.has(id)) presets.set(id, solve({...key, joints: {}}, state.digits))
    return presets.get(id)!
  })
  const solved = keys.map(key => solve(key, digitsOf(key)))
  const {steps, travel} = stand(skeleton, keys, solved, flat, loop, seconds)

  const euler = new Euler(0, 0, 0, 'ZYX'),
    q = new Quaternion()
  const joints = skeleton.names.map((_, i): Curve => {
    const rows = looped(
      times,
      solved.map(({euler: e}) =>
        new Quaternion().setFromEuler(euler.set(e[3 * i], e[3 * i + 1], e[3 * i + 2], 'ZYX')).toArray(),
      ),
      length,
    )
    return turns(rows.times, rows.values)
  })
  const track = (pick: (step: Step) => ArrayLike<number>, moves = false) => {
    const rows = looped(
      times,
      steps.map(pick),
      length,
      moves ? (row, turn) => [row[0] + turn * travel.x, row[1], row[2] + turn * travel.z] : undefined,
    )
    return rows
  }
  const smooth = (rows: {times: number[]; values: ArrayLike<number>[]}) => curve(rows.times, rows.values)
  const swing = (rows: {times: number[]; values: ArrayLike<number>[]}) => turns(rows.times, rows.values)
  const hips = smooth(track(({pelvis}) => pelvis.toArray(), true))
  const feet = skeleton.legs.map((leg, i) => ({
    leg,
    ankle: smooth(track(({feet}) => feet[i].ankle.toArray(), true)),
    foot: swing(track(({feet}) => feet[i].foot.toArray())),
    toes: swing(track(({feet}) => feet[i].toes.toArray())),
    state: smooth(track(({feet}) => [feet[i].heel, feet[i].clearance])),
    pole: smooth(track(({feet}) => feet[i].pole.toArray())),
  }))
  const life = recipe.life !== false ? breathing(skeleton, loop ? seconds : null) : null
  const world = skeleton.names.map(() => new Quaternion()),
    place = skeleton.names.map(() => new Vector3()),
    local = skeleton.names.map(() => new Quaternion())
  const row = new Float64Array(4),
    v = new Vector3()
  const pelvis = skeleton.joint('pelvis')

  const forward = () => {
    for (const i of skeleton.chain) {
      const p = skeleton.parents[i]
      if (p < 0) {
        world[i].copy(skeleton.binds[i]).multiply(local[i])
        place[i].copy(skeleton.offsets[i])
      } else {
        world[i].copy(world[p]).multiply(skeleton.binds[i]).multiply(local[i])
        place[i].copy(skeleton.offsets[i]).applyQuaternion(world[p]).add(place[p])
      }
    }
  }
  const store = (i: number, parent: Quaternion, turn: Quaternion) =>
    local[i].copy(parent).multiply(skeleton.binds[i]).invert().multiply(turn)

  const binder = (time: number, d: Float32Array | Float64Array): void => {
    const t = loop ? ((time % seconds) + seconds) % seconds : Math.max(0, Math.min(time, seconds))
    for (const [i, at] of joints.entries()) local[i].fromArray(at(t, row))
    life?.(t, local)
    forward()
    const done = loop ? t / seconds : 0
    const hip = new Vector3().fromArray(hips(t, row)).addScaledVector(travel, -done)
    if (life) hip.x += 0.002 * Math.sin((2 * Math.PI * t) / life.period)
    const legs = feet.map(({leg, ...foot}) => {
      const toe = skeleton.offsets[leg.ball]
      const flatFoot = new Quaternion().fromArray(foot.foot(t, row)),
        toes = new Quaternion().fromArray(foot.toes(t, row)),
        target = new Vector3().fromArray(foot.ankle(t, row)).addScaledVector(travel, -done)
      const [heel, clearance] = foot.state(t, row)
      const turned = pitched(flatFoot, toe, heel)
      if (heel <= 0) toes.copy(pitched(toes, toe, heel))
      // Roll over the ball of the foot, or over the heel, whichever is on the floor.
      const pivot = heel > 0 ? toe : leg.heel
      target.add(pivot.clone().applyQuaternion(flatFoot).sub(v.copy(pivot).applyQuaternion(turned)).setY(0))
      target.y = clearance - soleLow(leg, toe, turned, toes)
      const pole = new Vector3().fromArray(foot.pole(t, row))
      const socket = place[leg.thigh].clone().sub(place[pelvis])
      return {leg, turned, toes, target, pole, socket}
    })
    // Hips that are too high for a standing leg come down to it.
    for (const {leg, target, socket} of legs) {
      const reach = 0.9985 * (leg.upper + leg.lower),
        dx = hip.x + socket.x - target.x,
        dz = hip.z + socket.z - target.z
      hip.y = Math.min(hip.y, target.y - socket.y + Math.sqrt(Math.max(0, reach * reach - dx * dx - dz * dz)))
    }
    for (const {leg, turned, toes, target, pole, socket} of legs) {
      const {thigh, calf, foot, ball, upper, lower} = leg
      const span = target.clone().sub(hip).sub(socket),
        distance = Math.min(span.length(), (upper + lower) * 0.99999)
      span.normalize()
      const along = (upper * upper - lower * lower + distance * distance) / (2 * distance)
      const bend = pole.addScaledVector(span, -pole.dot(span)).normalize()
      const knee = span
        .clone()
        .multiplyScalar(along)
        .addScaledVector(bend, Math.sqrt(Math.max(0, upper * upper - along * along)))
      const shin = span.clone().multiplyScalar(distance).sub(knee)
      const point = (joint: number, next: number, to: Vector3) =>
        q
          .setFromUnitVectors(v.copy(skeleton.offsets[next]).applyQuaternion(world[joint]).normalize(), to.normalize())
          .multiply(world[joint])
          .clone()
      const top = point(thigh, calf, knee),
        bottom = point(calf, foot, shin)
      const parent = world[skeleton.parents[thigh]]
      store(thigh, parent, top)
      store(calf, top, bottom)
      store(foot, bottom, turned)
      store(ball, turned, toes)
    }
    d.fill(0)
    for (const [i, turn] of local.entries()) {
      euler.setFromQuaternion(turn, 'ZYX')
      d[9 * i + 3] = euler.x
      d[9 * i + 4] = euler.y
      d[9 * i + 5] = euler.z
    }
    hip.sub(place[pelvis]).toArray(d, 9 * skeleton.joint('root'))
  }
  /** Metres walked in one run of the clip. A loop walks on the spot, so this is what its feet slide back by. */
  return Object.assign(binder, {travel: travel.toArray()})
}

/** Quiet breathing and sway, in whole cycles of a loop. */
function breathing({joint}: Skeleton, length: number | null) {
  const breaths = length === null ? null : Math.max(1, Math.round(length / 3.6)),
    period = length === null ? 3.6 : length / breaths!
  const sway = length === null ? 7.2 : length
  const euler = new Euler(0, 0, 0, 'ZYX'),
    q = new Quaternion()
  const chest: [number, Vec3][] = [
    [joint('spine_02'), [0, 0, -0.25]],
    [joint('spine_04'), [0, 0, 0.7]],
    [joint('clavicle_l'), [0, -0.9, 0]],
    [joint('clavicle_r'), [0, -0.9, 0]],
    [joint('neck_01'), [0, 0, -0.35]],
  ]
  const head = joint('head')
  const add = (local: Quaternion[], i: number, x: number, y: number, z: number) =>
    local[i].multiply(q.setFromEuler(euler.set(x * rad, y * rad, z * rad, 'ZYX')))
  const apply = (t: number, local: Quaternion[]) => {
    const breath = 0.5 - 0.5 * Math.cos((2 * Math.PI * t) / period)
    for (const [i, [x, y, z]] of chest) add(local, i, x * breath, y * breath, z * breath)
    const a = (2 * Math.PI * t) / sway
    add(local, head, 0.8 * Math.sin(a), 0.5 * Math.sin(a + 1), 0.5 * Math.sin(2 * a))
  }
  return Object.assign(apply, {period})
}

/** Blinks and small eye movements, the same on every run. Glances stay out while the clip steers the eyes. */
function eyeTrack(last: number, fps: number, glances: boolean) {
  const step = eyeMotion(1)
  return Array.from({length: last + 1}, (_, i) => {
    const frame = {...step(i ? 1 / fps : 0)}
    const gain = Math.max(0, Math.min(1, Math.min(i, last - i) / 6))
    if (!glances) frame.x = frame.y = 0
    for (const k of Object.keys(frame) as (keyof typeof frame)[]) frame[k] *= gain
    return frame
  })
}

/** What a made clip depends on: the recipe, and what the character brings into it. */
export const clipSignature = (recipe: ClipRecipe, s: EditorState): string =>
  JSON.stringify([recipe, s.pose, s.amount, s.angles, s.digits, s.correctives, s.custom && s.detail, s.head])

/** A playable clip from its recipe, for one character. */
export function madeClip(id: string, recipe: ClipRecipe, state: EditorState, root: EpicEngine) {
  const {seconds, loop, keys} = recipe
  const head = root.head!
  let faces: Curve | undefined
  // Whole frames from the first to the last moment, so that a loop closes without a hitch.
  const last = Math.max(1, Math.round(seconds * madeFps)),
    fps = last / seconds
  const eyes =
    recipe.life !== false
      ? eyeTrack(
          last,
          fps,
          !keys.some(({gaze, expression}) => gaze || (typeof expression === 'object' && 'lookX' in expression)),
        )
      : null
  const faceCurve = () => {
    const all = fullKeys(keys, state)
    const known = new Map<string, Float32Array>()
    const raws = all.map(({expression}) => {
      const text = JSON.stringify(expression)
      if (!known.has(text))
        known.set(text, head.expressionRaw({...state.head, expression, rawExpression: {}} as FaceShape))
      return known.get(text)!
    })
    const rows = looped(
      all.map(({time}) => time),
      raws,
      loop ? seconds : null,
    )
    return curve(rows.times, rows.values)
  }
  const bound = new WeakMap<object, ReturnType<typeof bindMade>>()
  return {
    id,
    signature: clipSignature(recipe, state),
    label: id,
    length: seconds,
    fps,
    frames: last + 1,
    body: true,
    face: true,
    external: true,
    bind(_: unknown, rest: Pick<RestShape, 'joints' | 'rotations'>) {
      let binder = bound.get(rest)
      if (!binder) bound.set(rest, (binder = bindMade(recipe, state, root, rest as RestShape)))
      return binder
    },
    sampler() {
      const row = new Float64Array(263),
        raw = new Float32Array(263)
      return (time: number) => {
        faces ??= faceCurve()
        const t = Math.max(0, Math.min(time, seconds))
        raw.set(faces(t, row))
        if (eyes) raw.set(eyeChannels(head.rawControls!, raw)(eyes[Math.round(t * fps)]))
        return {raw}
      }
    },
  }
}
