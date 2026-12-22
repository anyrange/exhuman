import {CatmullRomCurve3, Vector3} from 'three'
import {random, smooth, lerp} from '../portrait/surface.ts'

const {sin, cos, PI, max, min} = Math

// A short layered bob with curtain fringe. Every guide leaves the parting, lies over the crown and is cut
// at its own height, then the last third flicks away from the head. Neighbouring guides share a lock, so
// the ends fall into pieces instead of one edge. Metres, around the head pivot at a height of 1.61.
export function shag(count: number, samples: number): {src: Float32Array} {
  const rng = random(77031),
    src = new Float32Array(count * samples * 3)
  const locks = Array.from({length: 96}, () => ({
    lift: rng(),
    turn: rng() - 0.5,
    drop: rng() - 0.5,
    curl: rng() - 0.5,
  }))
  for (let i = 0; i < count; i++) {
    const side = i % 2 ? 1 : -1,
      u = ((i >> 1) + rng()) / (count / 2)
    const lock = locks[Math.floor(u * 47.99) * 2 + (i % 2)]
    // Three layers: a short outer one, a middle one, and the long one underneath.
    const layer = i % 3,
      depth = (layer + rng()) / 3
    const angle = 0.1 + u ** 0.86 * (PI - 0.1) + 0.03 * lock.turn * (1 - depth)
    const fringe = 1 - smooth(0.42, 1.0, angle),
      nape = smooth(1.75, 2.6, angle),
      ear = smooth(0.75, 1.05, angle) * (1 - smooth(1.45, 1.8, angle))
    const start = 1.05 - 1.5 * u ** 0.85
    const root = new Vector3(side * (0.002 + rng() ** 3 * 0.02), 0.108 * cos(start), 0.101 * sin(start))
    const top = new Vector3(root.x / 0.089, root.y / 0.108, root.z / 0.102).normalize()
    // The curtain fringe parts over the brows: the strands nearest the middle are the shortest.
    const swept = angle + fringe * (0.06 + 0.3 * depth + 0.34 * lock.turn)
    const edge = new Vector3(side * sin(swept), 0.02, cos(swept)).normalize()
    const sideEnd = lerp(0.012, -0.066, (layer + 0.4 * rng()) / 2.4),
      napeEnd = lerp(-0.012, -0.086, (layer + 0.4 * rng()) / 2.4)
    const end =
      lerp(
        lerp(sideEnd, napeEnd, nape),
        lerp(0.034, -0.012, smooth(0.3, 0.95, angle)) + 0.03 * fringe * (lock.lift - 0.6),
        fringe,
      ) +
      0.034 * ear * depth +
      0.03 * lock.drop
    const points: Vector3[] = [root]
    const body = 0.014 + 0.02 * (1 - depth) * (1 - 0.7 * fringe)
    for (let j = 1; j <= 22; j++) {
      const f = j / 22,
        over = min(1, f * 1.55),
        fall = max(0, (f - 0.645) / 0.355)
      const d = top
        .clone()
        .lerp(edge, over * over * (2 - over))
        .normalize()
      const lift = body * smooth(0, 0.4, f) + 0.012 * sin(PI * min(1, f * 1.2))
      const p = new Vector3((0.083 + lift) * d.x, (0.108 + lift) * d.y, (0.1 + lift) * d.z)
      // Below the widest point the hair hangs, closing in on the neck at the back.
      p.y = lerp(p.y, end, fall)
      const tuck = 1 - (0.1 + 0.16 * nape) * depth * smooth(0.1, 0.9, fall)
      p.x *= tuck
      p.z *= tuck
      points.push(p)
    }
    // Cut each layer where it reaches its height, leaving room for the hook of its end.
    const hook = lerp(0.07, 0.046, depth) * (0.75 + 0.5 * lock.lift) * (1 - 0.25 * nape)
    const stop = points.findIndex((p, j) => j > 6 && p.y < end + hook * 0.55)
    const line = new CatmullRomCurve3(stop > 0 ? points.slice(0, stop + 1) : points)
    const out = new Vector3(side * sin(swept), 0, cos(swept)),
      along = new Vector3(side * cos(swept), 0, -sin(swept))
    // The fringe turns to the side, along the forehead. Everywhere else the ends turn away from the head.
    const aim = out
      .clone()
      .multiplyScalar(1 - 0.82 * fringe)
      .addScaledVector(along, 0.9 * fringe + (0.75 + 0.9 * lock.turn) * (1 - fringe) * (1 - 0.8 * nape))
      .normalize()
    const bend = lerp(2.5, 1.3, depth) * (0.8 + 0.4 * lock.lift) * (1 - 0.35 * fringe)
    const path = line.getSpacedPoints(16)
    const p = path[16].clone(),
      dir = path[16].clone().sub(path[14]).normalize()
    for (let j = 1; j <= 12; j++) {
      const a = bend * (j / 12) ** 1.15,
        step = dir.clone().multiplyScalar(cos(a)).addScaledVector(aim, sin(a))
      if (a > 1.2) step.y += 0.5 * (a - 1.2)
      p.addScaledVector(step, hook / 12)
      path.push(p.clone())
    }
    const whole = new CatmullRomCurve3(path)
    for (let j = 0; j < samples; j++) {
      const t = j / (samples - 1)
      const p = whole.getPointAt(t)
      const loose = smooth(0.3, 0.75, t)
      p.addScaledVector(along, loose * (0.007 - 0.004 * depth) * sin(t * 7 + lock.curl * 9 + i))
      p.addScaledVector(out, loose * 0.006 * cos(t * 8 + lock.curl * 7))
      src[(i * samples + j) * 3] = p.x
      src[(i * samples + j) * 3 + 1] = 1.61 + p.y
      src[(i * samples + j) * 3 + 2] = 0.01 + p.z
    }
  }
  return {src}
}
