// Retargeting uses the operation
// stack for the active preview asset.
import {Quaternion, Vector3} from 'three'
import {profile} from './retarget-data.ts'
import {createFBIK} from './retarget-pbik.ts'
import type {RestShape} from '../types/frame.ts'
import type {AnimatedBody, Retarget, RetargetBone} from '../types/motion.ts'

const q = () => new Quaternion(),
  v = () => new Vector3(),
  f = Math.fround
const rootBasis = q().setFromAxisAngle(new Vector3(1, 0, 0), -Math.PI / 2)

// Normalize each joint’s distance along the chain by its total length.
function parameters(chain: RetargetBone[], key: 'sourceBindT' | 'refT'): number[] {
  const lengths = [0]
  if (chain.length === 1) return [1]
  for (let i = 1; i < chain.length; i++)
    lengths.push(f(lengths[i - 1] + f(chain[i][key].distanceTo(chain[i - 1][key]))))
  const total = lengths.at(-1)!
  if (!(total > 1e-4)) throw new RangeError('Degenerate retarget chain at ' + chain[0].name)
  return lengths.map(d => f(d / total))
}

function fastLerp(out: Quaternion, a: Quaternion, b: Quaternion, t: number): Quaternion {
  if (!t) return out.copy(a)
  const k = a.dot(b) < 0 ? t - 1 : 1 - t
  return out.set(k * a.x + t * b.x, k * a.y + t * b.y, k * a.z + t * b.z, k * a.w + t * b.w).normalize()
}

function prepareChain(chain: RetargetBone[]) {
  const src = parameters(chain, 'sourceBindT'),
    dst = parameters(chain, 'refT'),
    last = src.length - 1
  const pairs = chain.map((bone, i) => {
    // Cache the two source bones and both static factors of the FK decoder.
    const p = dst[i]
    let lo = 0,
      hi = 0,
      alpha = 0
    if (p > 1 - 1e-4) {
      lo = hi = last
    } else if (p >= 1e-4) {
      hi = src.findIndex(s => s > p)
      lo = hi - 1
      alpha = (p - src[lo]) / (src[hi] - src[lo])
    }
    const a = chain[lo],
      b = chain[hi]
    const offset = fastLerp(q(), a.sourceBindQ, b.sourceBindQ, alpha).conjugate().multiply(bone.refQ)
    return {bone, a, b, alpha, offset}
  })
  const parent = chain[0].parent
  const alignment = parent ? parent.refQ.clone().conjugate().multiply(parent.sourceBindQ) : q()
  return {parent, alignment, pairs}
}

function prepareSkeleton(
  body: Pick<AnimatedBody, 'jointNames' | 'parents'>,
  rest: Pick<RestShape, 'joints' | 'rotations'>,
) {
  const {joints, rotations} = rest
  const byName: Record<string, RetargetBone> = Object.create(null),
    count = body.jointNames.length
  if (joints.length !== count * 3 || rotations.length !== count * 4)
    throw new RangeError('Retarget skeleton dimensions')
  const bones = profile.source.map(([name, parentName, x, y, z, qx, qy, qz, qw]): RetargetBone => {
    const parent = byName[parentName]
    const i = body.jointNames.indexOf(name)
    if (i < 0 || body.parents[i] !== (parent?.i ?? -1))
      throw new RangeError('Invalid MetaHuman retarget hierarchy at ' + name)
    const sourceBindT = new Vector3(x, y, z),
      sourceBindQ = new Quaternion(qx, qy, qz, qw).normalize()
    const refT = v()
      .fromArray(joints, 3 * i)
      .multiplyScalar(100)
    const refQ = q()
      .fromArray(rotations, 4 * i)
      .normalize()
    const invRefQ = refQ.clone().conjugate(),
      invLocal = invRefQ.clone(),
      offset = refT.clone()
    if (parent) {
      sourceBindT.applyQuaternion(parent.sourceBindQ).add(parent.sourceBindT)
      sourceBindQ.premultiply(parent.sourceBindQ).normalize()
      invLocal.multiply(parent.refQ)
      offset.sub(parent.refT).applyQuaternion(parent.invRefQ)
    }
    return (byName[name] = {
      i,
      name,
      parent,
      invRefQ,
      invLocal,
      offset,
      refT,
      refQ,
      sourceBindT,
      sourceBindQ,
      sourceQ: q(),
      sourceT: v(),
      worldQ: q(),
      worldT: v(),
      local: q(),
      body: null,
      effector: false,
    })
  })
  return {bones, byName, count}
}

// This separate pass exposes intermediate transforms for native solver
// comparisons. All buffers are owned by the pass and reused on each frame.
export function prepareRetargetPass(
  body: Pick<AnimatedBody, 'jointNames' | 'parents'>,
  rest: Pick<RestShape, 'joints' | 'rotations'>,
) {
  const {bones, byName, count} = prepareSkeleton(body, rest)
  const chains = Object.values(profile.chains).map(names => prepareChain(names.map(n => byName[n])))
  const pelvis = byName.pelvis
  const height = f(pelvis.refT.y),
    invHeight = f(1 / f(pelvis.sourceBindT.y))
  if (!(height > 1e-4)) throw new RangeError('Pelvis must be above the ground in Y-up metres')
  const hipRotation = pelvis.sourceBindQ.clone().conjugate().multiply(pelvis.refQ)
  const goals = profile.pins.map(names => {
    const start = byName[names[0]],
      end = byName[names.at(-1)!]
    const sourceLength = f(start.sourceBindT.distanceTo(end.sourceBindT))
    const targetLength = f(start.refT.distanceTo(end.refT))
    if (!(sourceLength > 1e-4 && targetLength > 1e-4)) throw new RangeError('Invalid IK reach at ' + end.name)
    end.goalT = v()
    end.goalQ = q()
    return {
      start,
      end,
      ratio: targetLength * f(1 / sourceLength),
      rotation: end.sourceBindQ.clone().conjugate().multiply(end.refQ),
    }
  })
  const ik = createFBIK(byName)
  const tmp = q(),
    align = q()
  function fk(localRotations: ArrayLike<number>, localTranslations: ArrayLike<number>): void {
    if (localRotations.length !== 4 * count || localTranslations.length !== 3 * count)
      throw new RangeError('Unexpected preview track length')
    for (let j = 0; j < bones.length; j++) {
      const {i, sourceT, sourceQ, parent} = bones[j]
      sourceQ.fromArray(localRotations, 4 * i).normalize()
      sourceT.fromArray(localTranslations, 3 * i).multiplyScalar(100)
      if (parent) {
        sourceT.applyQuaternion(parent.sourceQ).add(parent.sourceT)
        sourceQ.premultiply(parent.sourceQ).normalize()
      } else sourceT.applyQuaternion(rootBasis)
    }
    // PelvisMotionOp. This asset transfers the scaled absolute position.
    pelvis.worldT.copy(pelvis.sourceT).multiplyScalar(invHeight).multiplyScalar(height)
    pelvis.worldQ.multiplyQuaternions(pelvis.sourceQ, hipRotation).normalize()
    // TransformCurrentChainTransforms is a common left rotation of the
    // entire source chain. Nlerp commutes with that rotation.
    for (let i = 0; i < chains.length; i++) {
      const {parent, alignment, pairs} = chains[i]
      if (parent) align.copy(parent.worldQ).multiply(alignment).multiply(tmp.copy(parent.sourceQ).conjugate())
      else align.identity()
      for (let j = 0; j < pairs.length; j++) {
        const {a, b, alpha, bone, offset} = pairs[j]
        fastLerp(bone.worldQ, a.sourceQ, b.sourceQ, alpha).premultiply(align).multiply(offset).normalize()
        bone.worldT.copy(bone.offset)
        if (bone.parent) bone.worldT.applyQuaternion(bone.parent.worldQ).add(bone.parent.worldT)
      }
    }
    // Stash local channels that follow the solved limbs (neck, hands'
    // children, etc). No full skeleton copy or per-frame heap buffers.
    for (let i = 0; i < bones.length; i++) {
      const b = bones[i]
      if (!b.body && !b.effector) {
        b.local.copy(b.worldQ)
        if (b.parent) b.local.premultiply(tmp.copy(b.parent.worldQ).conjugate())
      }
    }
    // Stretch is relative to the source's straight-line bind reach.
    for (let i = 0; i < goals.length; i++) {
      const {start, end, ratio, rotation} = goals[i]
      end.goalT!.subVectors(end.sourceT, start.sourceT).multiplyScalar(ratio).add(start.worldT)
      end.goalQ!.multiplyQuaternions(end.sourceQ, rotation).normalize()
      // To avoid unstable Euler angles, snap nearly
      // vertical goals to +/-90 degrees pitch with zero roll. Expressed
      // in the converted DNA basis, its singularity test is x*y + z*w.
      const {x, y, z, w} = end.goalQ!,
        singularity = x * y + z * w
      if (Math.abs(singularity) > 0.4999995) {
        const sign = Math.sign(singularity)
        end.goalQ!.set(x, sign * x, sign * w, w).normalize()
      }
    }
  }
  return {bones, byName, count, fk, ik}
}

function writeZYX(d: Float64Array, k: number, r: Quaternion): void {
  const {x, y, z, w} = r,
    sin = 2 * (w * y - z * x)
  d[k + 4] = Math.asin(Math.max(-1, Math.min(1, sin)))
  if (Math.abs(sin) > 1 - 1e-13) {
    d[k + 3] = 0
    d[k + 5] = Math.atan2(2 * (z * w - x * y), 1 - 2 * (x * x + z * z))
  } else {
    d[k + 3] = Math.atan2(2 * (y * z + w * x), 1 - 2 * (x * x + y * y))
    d[k + 5] = Math.atan2(2 * (x * y + w * z), 1 - 2 * (y * y + z * z))
  }
}

/**
 * Compile once for a given target bind. The caller supplies absolute DNA
 * XYZW rotations, metric local translations and zeroed poser channels.
 * Returns the same output array. No sample state is carried across calls.
 */
export function createRetargeter(
  body: Pick<AnimatedBody, 'jointNames' | 'parents'>,
  rest: Pick<RestShape, 'joints' | 'rotations'>,
): Retarget {
  const {bones, byName, count, fk, ik} = prepareRetargetPass(body, rest)
  const {pelvis} = byName,
    inv = q(),
    delta = v()
  return function retarget(localRotations, localTranslations, d) {
    if (d.length !== 9 * count) throw new RangeError('Unexpected poser output length')
    fk(localRotations, localTranslations)
    ik()
    // None translation mode and PBIK's final removal of stretch preserve
    // all local offsets except the free pelvis.
    inv.copy(pelvis.parent!.worldQ).conjugate()
    delta
      .subVectors(pelvis.worldT, pelvis.parent!.worldT)
      .applyQuaternion(inv)
      .sub(pelvis.offset)
      .multiplyScalar(0.01)
      .toArray(d, 9 * pelvis.i)
    for (let j = 0; j < bones.length; j++) {
      const b = bones[j]
      if (b.body || b.effector) b.local.multiplyQuaternions(inv.copy(b.parent!.worldQ).conjugate(), b.worldQ)
      b.local.premultiply(b.invLocal).normalize()
      writeZYX(d, b.i * 9, b.local)
    }
    return d
  }
}
