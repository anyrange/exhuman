import {CatmullRomCurve3, Vector3} from 'three'
import {random, smooth, lerp} from '../portrait/surface.ts'

const {sin, cos, PI, max, min, floor} = Math

/** Guides of one lock on one side. They fan out over the scalp and meet at the tip. */
const members = 4
const golden = 0.61803399

/** One lock of a layered cut. Metres and radians, around the head pivot. */
interface Lock {
  /** Azimuth the lock falls at: 0 is the face, PI the nape. */
  angle: number
  /** Where along the way from the parting to the edge the lock is rooted. */
  root: number
  /** Height at which the lock leaves the head and flicks out. */
  leave: number
  /** Ends the lock after this share of the way to the edge, for cuts that stay short on the crown. */
  travel?: number
  /** Height of the hair over the scalp. */
  lift: number
  /** Length of the flicked end, and how far it turns. */
  hook: number
  bend: number
  /** Direction of the flick: away from the head, and along it toward the back. */
  out: number
  back: number
  /** Strength of the slow wave through the lock. */
  wave: number
  /** Half the angle the guides cover at the roots, and the share of it left at the tip. */
  fan: number
  close: number
}

/** The shag's lock at place `n` of `count`, from the middle of the fringe to the nape. */
function shagLock(n: number, count: number, rng: () => number): Lock {
  const wisps = 2,
    curtain = 10
  const a = rng() - 0.5,
    b = rng() - 0.5,
    c = rng() - 0.5
  // A few thin strands over the forehead, with skin between them.
  if (n < wisps) {
    const f = (n + 0.5) / wisps
    return {
      angle: 0.04 + 0.56 * f + 0.08 * a,
      root: 0.02 * rng(),
      leave: lerp(0.042, 0.03, f) + 0.012 * b,
      lift: 0.019 + 0.004 * c,
      hook: 0.024 + 0.01 * rng(),
      bend: 0.7 + 0.5 * a,
      out: 0.25,
      back: 1,
      wave: 0.35,
      fan: 0.16,
      close: 0.45,
    }
  }
  // The curtain leaves the front of the parting, sweeps over the temple and turns away from the face.
  if (n < curtain) {
    const f = (n - wisps + 0.5) / (curtain - wisps)
    return {
      angle: 0.7 + 0.45 * f + 0.05 * a,
      root: 0.12 * rng() * f,
      leave: lerp(0.028, 0.004, (n * golden) % 1) + 0.008 * b,
      lift: lerp(0.02, 0.028, f) + 0.003 * c,
      hook: 0.05 + 0.014 * rng(),
      bend: 1.7 + 0.5 * a,
      out: 0.55,
      back: 0.95,
      wave: 0.8,
      fan: 0.12,
      close: 0.2,
    }
  }
  // Sides and back: four layers, cut at different heights and mixed all around the head.
  const f = (n - curtain + 0.5) / (count - curtain),
    layer = [0, 2, 1, 3][n % 4]!,
    angle = 0.92 + (PI - 0.94) * f + 0.05 * a
  const nape = smooth(1.8, 2.7, angle),
    ear = 1 - smooth(1.3, 1.75, angle)
  return {
    angle,
    root: [0.02, 0.16, 0.36, 0.56][layer]! + 0.12 * rng(),
    leave: [0.04, 0.012, -0.018, -0.04][layer]! + [0, 0, 0.012, 0.026][layer]! * ear - 0.024 * nape + 0.022 * b,
    lift: [0.031, 0.026, 0.019, 0.012][layer]! + 0.003 * c,
    hook: [0.062, 0.058, 0.052, 0.044][layer]! * (0.85 + 0.35 * rng()),
    bend: [2.35, 2.1, 1.8, 1.5][layer]! + 0.7 * a,
    out: 0.8,
    back: (0.75 + 0.8 * c) * (1 - 0.85 * nape),
    wave: 1,
    fan: 0.21,
    close: 0.12,
  }
}

/**
 * Guides of a layered cut. Every lock is rooted somewhere between the parting and the edge, lies over the
 * crown, leaves the head at its own height and flicks away from it. The guides of a lock meet at its tip,
 * so that the ends are separate pieces.
 */
function layered(
  count: number,
  samples: number,
  seed: number,
  lockAt: (n: number, count: number, rng: () => number) => Lock,
): {src: Float32Array} {
  const rng = random(seed),
    src = new Float32Array(count * samples * 3)
  const perSide = Math.ceil(count / 2 / members)
  const locks = Array.from({length: perSide * 2}, (_, i) => ({
    ...lockAt(i >> 1, perSide, rng),
    phase: rng() * 2 * PI,
  }))
  const top = new Vector3(),
    edge = new Vector3(),
    d = new Vector3()
  for (let i = 0; i < count; i++) {
    const side = i % 2 ? 1 : -1,
      place = i >> 1,
      lock = locks[floor(place / members) * 2 + (i % 2)]!
    const across = ((place % members) - (members - 1) / 2) / ((members - 1) / 2) + 0.4 * (rng() - 0.5)
    const loose = rng() - 0.5,
      lift = lock.lift + 0.004 * loose
    // Roots run along the parting from the forehead to the back of the crown.
    const start = 1.02 - 1.5 * min(1, lock.angle / PI) ** 0.8 + 0.11 * across
    const cross = max(0, 1.6 * rng() - 0.6) * (1 - lock.root)
    const points: Vector3[] = []
    const first = lock.root + 0.05 * rng() - 0.025
    for (let j = 0; j <= 72; j++) {
      const f = first + 0.036 * j
      const angle = lock.angle + across * lock.fan * lerp(1, lock.close, smooth(0.15, 0.95, f))
      // Some strands start past the parting and lie across it.
      top.set(-side * 0.09 * cross, cos(start), sin(start))
      edge.set(side * sin(angle), 0, cos(angle))
      const over = min(1, f)
      d.copy(top).lerp(edge, over * (1.35 - 0.35 * over))
      d.normalize()
      // The hair rounds over the crown: full height only down the sides, or the parting cuts a deep notch.
      const h = lift * smooth(-0.07, 0.09, f - first) * lerp(1, 0.52, max(0, d.y) ** 2)
      const p = new Vector3((0.085 + h) * d.x, (0.109 + 1.1 * h) * d.y, (0.101 + h) * d.z)
      // Below the widest point the hair hangs, closing in on the neck at the back.
      const fall = max(0, f - 1),
        tuck = 1 - 0.55 * min(0.6, fall) * smooth(1.7, 2.6, angle)
      p.x *= tuck
      p.y -= 0.16 * fall
      p.z *= tuck
      points.push(p)
      if (j > 5 && (p.y < lock.leave + 0.004 * loose || f - first > (lock.travel ?? 9))) break
    }
    const path = new CatmullRomCurve3(points).getSpacedPoints(20)
    const angle = lock.angle + across * lock.fan * lock.close
    const out = new Vector3(side * sin(angle), 0, cos(angle)),
      back = new Vector3(side * cos(angle), 0, -sin(angle))
    const aim = out.clone().multiplyScalar(lock.out).addScaledVector(back, lock.back).normalize()
    const p = path[20]!.clone(),
      dir = p.clone().sub(path[18]!).normalize()
    const hook = lock.hook * (1 + 0.35 * loose),
      bend = lock.bend * (1 + 0.25 * (rng() - 0.5))
    for (let j = 1; j <= 14; j++) {
      const a = bend * (j / 14) ** 1.2
      const step = dir.clone().multiplyScalar(cos(a)).addScaledVector(aim, sin(a))
      p.addScaledVector(step, hook / 14)
      path.push(p.clone())
    }
    const whole = new CatmullRomCurve3(path),
      length = whole.getLength()
    for (let j = 0; j < samples; j++) {
      const t = j / (samples - 1),
        at = whole.getPointAt(t)
      // A slow wave through the whole lock, so that it never hangs as a flat sheet.
      const wave = smooth(0.35, 0.75, t) * min(1, length / 0.16) * lock.wave
      at.addScaledVector(back, wave * 0.008 * sin(t * length * 62 + lock.phase + 0.5 * loose))
      at.addScaledVector(out, wave * 0.005 * cos(t * length * 55 + lock.phase * 1.7))
      const k = (i * samples + j) * 3
      src[k] = at.x
      src[k + 1] = 1.61 + at.y
      src[k + 2] = 0.01 + at.z
    }
  }
  return {src}
}

/** The pixie's lock at place `n` of `count`. Short everywhere, close at the nape and above the ears. */
function pixieLock(n: number, count: number, rng: () => number): Lock {
  const fringe = 8
  const a = rng() - 0.5,
    b = rng() - 0.5,
    c = rng() - 0.5
  if (n < fringe) {
    const f = (n + 0.5) / fringe
    return {
      angle: 0.05 + 0.95 * f + 0.06 * a,
      root: 0.06 * rng(),
      leave: lerp(0.05, 0.018, f) + 0.026 * b,
      lift: 0.02 + 0.004 * c,
      hook: 0.026 + 0.012 * rng(),
      bend: 0.8 + 0.5 * a,
      out: 0.25,
      back: 1,
      wave: 0.4,
      fan: 0.14,
      close: 0.3,
    }
  }
  const place = n - fringe,
    f = (place + 0.5) / (count - fringe),
    layer = [0, 2, 1, 0, 3][place % 5]!,
    angle = 0.95 + (PI - 0.97) * f + 0.06 * a
  const nape = smooth(1.75, 2.4, angle)
  return {
    angle,
    root: [0.02, 0.24, 0.46, 0.68][layer]! + 0.1 * rng() + [0, 0.02, 0.08, 0.3][layer]! * nape,
    leave: lerp(0.012, -0.066, nape) + 0.012 * b,
    travel: 0.62 + 0.14 * c,
    lift: [0.024, 0.02, 0.014, 0.007][layer]! + 0.003 * c,
    hook: [0.03, 0.028, 0.022, 0.016][layer]! * (0.8 + 0.4 * rng()),
    bend: [0.9, 0.75, 0.5, 0.2][layer]! + 0.5 * a,
    out: 0.7,
    back: 0.9 * (1 - 0.8 * nape),
    wave: 0.5,
    fan: 0.24,
    close: 0.5,
  }
}

/** The lob's lock at place `n` of `count`. One length down to the collarbone, a little longer in front. */
function lobLock(n: number, count: number, rng: () => number): Lock {
  const f = (n + 0.5) / count,
    layer = [0, 2, 1, 3][n % 4]!,
    a = rng() - 0.5,
    b = rng() - 0.5,
    c = rng() - 0.5
  return {
    angle: 0.74 + (PI - 0.76) * f + 0.04 * a,
    root: [0, 0.05, 0.24, 0.5][layer]! * smooth(0, 0.15, f) + 0.08 * rng(),
    leave: -0.146 - 0.016 * (1 - smooth(0.1, 0.6, f)) + 0.022 * b,
    lift: [0.025, 0.022, 0.016, 0.01][layer]! + 0.003 * c,
    hook: 0.036 + 0.01 * rng(),
    bend: 0.9 + 0.5 * a,
    out: -0.7,
    back: 0.25,
    wave: 0.9,
    fan: 0.17,
    close: 0.55,
  }
}

/** A short shag with a parted, airy fringe and ends that flick out at several heights. */
export const shag = (count: number, samples: number): {src: Float32Array} => layered(count, samples, 77031, shagLock)

/** A pixie: short, textured, swept to the side of the parting. */
export const pixie = (count: number, samples: number): {src: Float32Array} => layered(count, samples, 5113, pixieLock)

/** A long bob that ends at the collarbone. */
export const lob = (count: number, samples: number): {src: Float32Array} => layered(count, samples, 90217, lobLock)
