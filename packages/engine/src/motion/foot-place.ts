// Copied leg angles make planted feet slide when the clip's skeleton has other
// proportions than the character. Bend each leg to put the foot back on the
// clip's own path. The foot keeps its orientation.
import {Quaternion, Vector3} from 'three'
import type {RestShape} from '../types/frame.ts'

const up = new Vector3(0, 1, 0)
const sides = ['l', 'r'] as const
export type LegId = (typeof sides)[number]
export type Balls = Record<LegId, Vector3>

/** Approach full extension gradually. A hard stop snaps the knee straight. */
export function reach(distance: number, length: number): number {
  const near = 0.995 * length,
    rest = length - near
  return distance < near ? distance : near + rest * (1 - Math.exp((near - distance) / rest))
}

const from = new Vector3(),
  to = new Vector3(),
  axis = new Vector3(),
  pole = new Vector3(),
  bend = new Vector3(),
  q = new Quaternion()

interface LegBones {
  ids: number[]
  /** Lengths of thigh and shin. */
  bone: number
  next: number
  /** Forward, in the frame of the thigh. */
  facing: Vector3
}

// h, k and a: the hip, knee and ankle now. The knee keeps its plane. A nearly
// straight leg has none, so it bends forward.
function bendTo(
  {ids, bone, next, facing}: LegBones,
  world: Quaternion[],
  h: Vector3,
  k: Vector3,
  a: Vector3,
  goal: Vector3,
) {
  const [upper, lower] = ids
  axis.subVectors(goal, h)
  const d = Math.max(Math.abs(bone - next) + 1e-4, reach(axis.length(), bone + next))
  axis.normalize()
  pole.subVectors(k, h).addScaledVector(from.copy(facing).applyQuaternion(world[upper]), 0.02)
  pole.addScaledVector(axis, -pole.dot(axis))
  if (pole.lengthSq() < 1e-10) pole.crossVectors(up, axis)
  pole.normalize()
  const along = (bone * bone + d * d - next * next) / (2 * d)
  bend
    .copy(h)
    .addScaledVector(axis, along)
    .addScaledVector(pole, Math.sqrt(Math.max(0, bone * bone - along * along)))
  from.subVectors(k, h).normalize()
  to.subVectors(bend, h).normalize()
  world[upper].premultiply(q.setFromUnitVectors(from, to)).normalize()
  from.subVectors(a, k).normalize()
  to.copy(h).addScaledVector(axis, d).sub(bend).normalize()
  world[lower].premultiply(q.setFromUnitVectors(from, to)).normalize()
}

/** Is this a standing rest pose that faces forward, with both legs straight down and level toes? */
export function standing(at: (joint: string) => Vector3 | undefined): boolean {
  const legs = sides.map(side => {
    const [thigh, calf, foot, ball] = ['thigh_', 'calf_', 'foot_', 'ball_'].map(name => at(name + side))
    if (!thigh || !calf || !foot || !ball) return undefined
    const length = thigh.distanceTo(calf) + calf.distanceTo(foot)
    return thigh.y - foot.y > 0.97 * length ? {length, thigh, toe: ball.y} : undefined
  })
  const [left, right] = legs
  if (!left || !right) return false
  // Source paths use world axes directly. Sideways or backward bind poses
  // can put a goal behind the character or across the opposite leg.
  return (
    left.thigh.x - right.thigh.x > Math.abs(left.thigh.z - right.thigh.z) &&
    Math.abs(left.toe - right.toe) < 0.05 * left.length
  )
}

/** Carry the ball of each foot along the source path, scaled to the character. */
export function footPlacer(
  {jointNames, parents}: {jointNames: readonly string[]; parents: ArrayLike<number>},
  {joints, rotations}: Pick<RestShape, 'joints' | 'rotations'>,
  /** The hip and balls of the clip's skeleton at rest. */
  source: {hip: Vector3; balls: Balls},
  scale: number,
): (world: Quaternion[], travel: Vector3, balls: Balls) => void {
  const id = (name: string) => {
    const i = jointNames.indexOf(name)
    if (i < 0) throw Error('Missing joint ' + name)
    return i
  }
  const at = (i: number) => new Vector3().fromArray(joints, 3 * i)
  const turn = (i: number) => new Quaternion().fromArray(rotations, 4 * i).normalize()
  /** A joint's place in the frame of its parent. */
  const offset = (i: number) => at(i).sub(at(parents[i])).applyQuaternion(turn(parents[i]).invert())
  const pelvis = id('pelvis'),
    hip = at(pelvis)
  const legs = sides.map(side => {
    const ids = ['thigh_', 'calf_', 'foot_', 'ball_'].map(name => id(name + side))
    if (ids.some((i, k) => parents[i] !== (k ? ids[k - 1] : pelvis))) throw Error('Unexpected leg hierarchy.')
    const offsets = ids.map(offset)
    return {
      side,
      ids,
      offsets,
      floor: at(ids[3]).y,
      bone: offsets[1].length(),
      next: offsets[2].length(),
      facing: new Vector3(0, 0, 1).applyQuaternion(turn(ids[0]).invert()),
    }
  })
  const h = new Vector3(),
    k = new Vector3(),
    a = new Vector3(),
    goal = new Vector3(),
    toe = new Vector3()
  // world: joint rotations, corrected in place. travel: the pelvis's offset
  // from its rest place. balls: the source's balls now, by side.
  return (world, travel, balls) => {
    for (const leg of legs) {
      const {side, ids, offsets, floor} = leg
      h.copy(offsets[0]).applyQuaternion(world[pelvis]).add(hip).add(travel)
      k.copy(offsets[1]).applyQuaternion(world[ids[0]]).add(h)
      a.copy(offsets[2]).applyQuaternion(world[ids[1]]).add(k)
      goal.copy(balls[side]).sub(source.hip).multiplyScalar(scale).add(hip)
      goal.y = floor + scale * (balls[side].y - source.balls[side].y)
      goal.sub(toe.copy(offsets[3]).applyQuaternion(world[ids[2]]))
      bendTo(leg, world, h, k, a, goal)
    }
  }
}
