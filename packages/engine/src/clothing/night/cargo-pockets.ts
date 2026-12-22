import {Vector3} from 'three'
import type {CargoPatch, CargoPocketsArgs} from '../../types/night-outerwear.ts'
import {mix, smooth, bell} from '../sand-finish.ts'
import {wire} from './hipChain-hardware.ts'

const {PI, cos, sin, min, max} = Math

export function cargoPockets({b, P, section, button, welt, sign, mm, ease}: CargoPocketsArgs): void {
  // Two bellows pockets. The front edge fans across the leg as each
  // pocket fills, while a centre pleat takes up the width under the flap.
  const flaps: CargoPatch[] = [],
    pleats: CargoPatch[] = []
  for (const [top, length, phase] of [
    [426, 192, sign],
    [645, 164, 2.2 + sign],
  ]) {
    const low = top > 600
    const patch = (x: number, y: number, lift = 0): Vector3 => {
      const edge = min(x, 1 - x)
      const sway = 0.007 * sin(4 * y + phase) * sin(PI * y)
      const u = mix(0.757 - 0.045 * y, 1.151 + 0.019 * y, x) + sway
      const h = top + 22 + (length - 22) * y + 6 * sin(PI * x) + 5 * sin(2 * PI * x + phase) * y
      const line = x + 0.016 * sin(y * 5 + phase) + 0.022 * sin(y * PI) * sin(x * PI * 2)
      const pleat =
        11 * bell((line - 0.51) / 0.106) - 24 * bell((line - 0.419) / 0.036) - 25 * bell((line - 0.598) / 0.036)
      const tug = y + 0.29 * sin(x * 4 + phase)
      const pinch = 5 * bell((tug - 0.69) / 0.1) - 5 * bell((tug - 0.81) / 0.073)
      // Tension radiating from the flap corners produces two unequal
      // diagonal folds that open toward the central inverted pleat.
      const draw = x < 0.5 ? y + 1.32 * x : y + 1.16 * (1 - x)
      const diagonal =
        (12 * bell((draw - 0.92) / 0.087) - 13 * bell((draw - 1.02) / 0.071)) *
        bell((x - 0.5) / 0.38) *
        smooth((y - 0.21) / 0.17)
      const ridge = 5 * bell((x - 0.157 - 0.04 * sin(y * 5 + phase)) / 0.056)
      const fan =
        bell((x - 0.725) / 0.13) *
        (11 * bell((y - 0.46 + 1.4 * (x - 0.7)) / 0.104) - 16 * bell((y - 0.43 + 1.24 * (x - 0.7)) / 0.103))
      const body =
        14 +
        2.5 * cos(7 * x + 4 * y) +
        pleat +
        pinch +
        fan +
        diagonal +
        ridge +
        3 * sin(17 * x - 6 * y) -
        8 * bell((edge - 0.13) / 0.048)
      const gather = smooth(edge / 0.09) * smooth((1 - y) / 0.079)
      const expansion = smooth((y - 0.242) / 0.175)
      const spacing = 12 * smooth(y / 0.17) * smooth(edge / 0.225)
      return P(u, h, 1.8 + gather * mix(spacing, max(2, body), expansion) + lift)
    }
    pleats.push(patch)
    const pocket = section('pockets', 38, 26, (u, v) => patch(u, v))
    for (const [j, row] of pocket.entries())
      for (const [i, v] of row.entries()) {
        const x = i / 38,
          y = j / 26
        const line = x + 0.016 * sin(y * 5 + phase) + 0.022 * sin(y * PI) * sin(x * PI * 2)
        const tug = y + (x < 0.5 ? 1.32 * x : 1.16 * (1 - x))
        b.occlusion[v.id] = min(
          0.96,
          0.88 * bell((y - 0.17) / 0.16) +
            0.81 * bell((line - 0.419) / 0.051) +
            0.51 * bell((tug - 1.02) / 0.073) * bell((x - 0.5) / 0.38) +
            0.88 * bell((line - 0.598) / 0.046) +
            0.57 * bell((min(x, 1 - x) - 0.136) / 0.056),
        )
        b.uv[2 * v.id] = 1 + 0.167 * x + (low ? 0.22 : 0)
        b.uv[2 * v.id + 1] = 0.001 * (length - 22) * y
      }
    for (const x of [0.021, 0.979]) welt(26, (v, q, l) => patch(x + q * 0.006, v, l), 4.6, 0.72)
    welt(38, (u, q, l) => patch(u, 0.975 + q * 0.006, l), 4, 0.76)

    // The flap covers the top gather, with a folded underside and
    // compressed double stitching around rounded placket corners.
    const flap = (x: number, y: number, lift = 0): Vector3 => {
      const u = 0.753 + 0.405 * x + (low ? 0.022 : 0) + 0.008 * y * cos(4 * x + phase)
      // The turned lower edge pulls up under each metal keeper.
      const keeper = bell((x - 0.19) / 0.088) + bell((x - 0.83) / 0.09)
      const h =
        top + (low ? 65 : 62) * y - 5 * x + 2 * sin(PI * x + phase) - (6 * Math.pow(2 * x - 1, 10) + 2.6 * keeper) * y
      const side = smooth(min(x, 1 - x) / 0.13)
      const press = 2.2 * sin(8 * x + phase) + 1.5 * sin(19 * x - 2 * y) - 2.8 * keeper
      const fold =
        2.7 + (12 + side * (12 + press) + 1.7 * sin(5 * y - 4 * x)) * smooth(y / 0.64) - 2 * smooth((y - 0.74) / 0.26)
      return P(u, h, fold + lift)
    }
    flaps.push(flap)
    const flapFront = section('pockets', 30, 14, (u, v) => flap(u, v))
    for (const [j, row] of flapFront.entries())
      for (const [i, v] of row.entries()) {
        const x = i / 30,
          y = j / 14
        b.occlusion[v.id] =
          0.23 + 0.27 * bell((y - 0.15) / 0.14) + 0.38 * bell((x - 0.19) / 0.085) + 0.38 * bell((x - 0.81) / 0.085)
        b.uv[2 * v.id] = 1.5 + 0.157 * x + (low ? 0.22 : 0)
        b.uv[2 * v.id + 1] = 0.062 * y
      }
    section('pockets', 30, 3, (x, y) => flap(x, 1 + 0.021 * sin(PI * y), -3.4 * y))
    section('pockets', 30, 5, (x, y) => flap(x, 1 - y, -3.4))
    for (const x of [0, 1]) section('pockets', 14, 2, (u, v) => flap(x, u, -3.4 * v))
    for (const y of [0.055, 0.904, 0.973]) welt(30, (u, q, l) => flap(u, y + q * 0.017, l), 3, 0.51)
    for (const x of [0.029, 0.971]) welt(14, (u, q, l) => flap(x + q * 0.005, u, l), 3, 0.57)
    for (const x of low ? [0.08, 0.5, 0.91] : [0.056, 0.16, 0.91]) button(flap, x, 0.692, 0.00417, 1.27)
    for (const edge of [low ? 0.195 : 0.303, 0.805]) {
      const keeper = (x: number, y: number, l = 0): Vector3 =>
        flap(edge + 0.127 * (x - 0.5), y, 1.75 + l + 0.94 * sin(PI * x))
      section('straps', 5, 14, (x, y) => keeper(x, y))
      for (const y of [0.29, 0.78]) button(keeper, 0.5, y, 0.0031, 1.25)
    }
  }

  // Turned pocket opening above the knee and two narrow sewn darts.
  const slit = (x: number, q: number, l: number): Vector3 =>
    P(0.525 + 0.442 * x, 247 - 8 * x + q + 3 * sin(PI * x), l + 1.2 * sin(PI * x))
  const cut = section('pockets', 30, 7, (x, y) => slit(x, -3 + 10 * y, 1.4 + 1.5 * sin(y * PI)))
  for (const [j, row] of cut.entries()) for (const v of row) b.occlusion[v.id] = 0.14 + 0.83 * bell((j - 6) / 2.2)
  welt(25, slit, 6, 3.2)
  for (const x of [0.012, 0.98]) button(slit, x, 0, 0.0033, 4.1)
  for (const x of [0.545, 0.914]) {
    const dart = (v: number, q: number, l: number): Vector3 =>
      P(x + 0.049 * v + 0.0034 * q, 245 + 140 * v, l + 3.03 * (1 - v))
    welt(24, dart, 3, 1.3)
    welt(24, (v, q, l) => dart(v, q + 6 * (1 - v), l), 2.6, 0.7)
    button(dart, 0.016, 2, 0.0026, 2)
  }

  // Leather tails fold around the rings. Shape each strap between
  // attachment points, so that the tips stay free of the leg below.
  function ring(p: Vector3, width: number, height: number, angle: number): void {
    const loop: Vector3[] = []
    for (let i = 0; i < 22; i++) {
      const t = (2 * PI * i) / 22,
        w = width * mm * cos(t)
      loop.push(new Vector3(p.x - sign * w * sin(angle), p.y + height * mm * sin(t), p.z + w * cos(angle)))
    }
    wire(b, 'hardware', loop, new Vector3(sign * cos(angle), 0, sin(angle)), 1.66 * mm)
  }
  function hang(knots: Vector3[], width: number, angle: number, leather: boolean): CargoPatch {
    const [start] = knots,
      end = knots[knots.length - 1]
    const path = (x: number, v: number, l = 0): Vector3 => {
      const y = mix(start.y, end.y, v)
      const i = v >= 1 ? knots.length - 1 : knots.findIndex((p, i) => i && p.y <= y)
      const a = knots[i - 1],
        d = knots[i]
      const t = (a.y - y) / (a.y - d.y)
      // Tangents follow the neighbouring supports. A hard bend at
      // every control point would make slack webbing look creased.
      const before = knots[max(0, i - 2)],
        after = knots[min(i + 1, knots.length - 1)]
      const p = a.clone().lerp(d, smooth(t))
      const span = a.y - d.y
      p.addScaledVector(d.clone().sub(before), (span * t * (1 - t) ** 2) / (before.y - d.y))
      p.addScaledVector(after.clone().sub(a), (-span * t * t * (1 - t)) / (a.y - after.y))
      const turn = angle + 0.27 * sin(PI * 2 * v + sign) + 0.08 * sin(v * 13 + 2)
      const dx = (x - 0.5) * width
      p.x += sign * mm * (l * cos(turn) - dx * sin(turn) + 1.4 * sin(t * PI) ** 2)
      p.z += mm * (l * sin(turn) + dx * cos(turn) + 2 * sin(8 * v) * v)
      return p
    }
    const profile = [
      [0, -1.7],
      [0, 0],
      [0.5, 0.43],
      [1, 0],
      [1, -1.7],
      [0, -1.7],
    ]
    const kind = leather ? 'straps' : 'seams'
    section(kind, 5, 46, (x, v, i) => path(profile[i][0], v, profile[i][1]))
    section(kind, 4, 1, (x, y) => path(x, 1, -1.7 * y))
    section(kind, 5, 8, (x, v) => path(x, 0.016 - 0.016 * cos(PI * v), 0.63 + 2.9 * sin(PI * v)))
    if (!leather) for (const x of [0.12, 0.88]) welt(42, (v, q, l) => path(x + q * 0.066, v, l), 1.75, 0.22)
    return path
  }
  const tab = (x: number, v: number, l = 0): Vector3 =>
    P(0.803 + (x - 0.5) * 0.059, 240 + 31 * v, 5 + l + 2.5 * sin(PI * v))
  section('straps', 5, 9, (u, v) => tab(u, v))
  section('straps', 6, 8, (x, v) => tab(x, 0.921 + 0.128 * sin(v * PI), 0.97 + 3.1 * cos(v * PI)))
  const anchor = tab(0.5, 1, 1)
  anchor.y -= 6 * mm
  ring(anchor, 10, 9, 0.45)
  anchor.y -= 8 * mm
  const lead = hang(
    [
      anchor,
      P(0.832, 357, 8),
      P(0.845, 410, 7),
      flaps[0](0.295, 0.39, 9 + ease * 0.14),
      flaps[0](0.295, 0.63, 10 + ease * 0.14),
      flaps[0](0.296, 0.96, 10 + ease * 0.1),
      P(0.9, 549, 35 + ease * 0.11),
    ],
    16,
    0.34,
    true,
  )
  for (let i = 0; i < 12; i++) button(lead, 0.5, 0.043 + i * 0.084, 0.00336, 1.14)

  for (const [index, x, z, stop] of [
    [0, 0.805, -0.032, 808 + 24 * sign],
    [1, 0.195, 0.064, 890 + 3 * sign],
  ]) {
    const anchor = flaps[index](x, 0.982, index ? 6.4 : 4)
    anchor.y -= 8 * mm
    ring(anchor, 9, 10, 0)
    anchor.y -= 9 * mm
    const exit = anchor.clone()
    exit.x += sign * mm * (index ? 17 : 8 + ease * 0.54)
    exit.y -= 55 * mm
    const tail = P(1, stop)
    // The front tape clears the bellows, then hangs in front of the
    // tapering calf. The shorter rear tape ends against the pocket.
    tail.x = exit.x + sign * mm * (index ? -28 : -5 + ease * 0.15)
    tail.z = z
    const mid = exit.clone().lerp(tail, 0.51)
    mid.x += sign * mm * (index ? 1 : 1 + ease * 0.22)
    const drape = mid.clone().lerp(tail, 0.54)
    drape.x -= sign * mm * 8
    const shoulder = anchor.clone().lerp(exit, 0.3)
    shoulder.x += sign * mm * (index ? 8 : ease * 0.14)
    const path = index ? [anchor, shoulder, exit, mid, drape, tail] : [anchor, shoulder, exit, mid, tail]
    const web = hang(path, 13, index ? 0.71 : -0.69, false)
    button(web, 0.5, 0.048, 0.0027, 1.3)
  }
  // The central return is caught in the base seam. The valleys to
  // either side open up independently under the hanging hardware.
  for (const [index, patch] of pleats.entries()) {
    const fold = (x: number, y: number, l = 0): Vector3 => {
      const w = 0.503 - 0.009 * sin(y * 5 + sign) + 0.109 * (x - 0.5)
      const tuck = smooth(y / 0.122) * smooth((1 - y) / 0.092)
      return patch(w, 0.246 + 0.731 * y, l + 1.07 + tuck * (3.51 + 1.2 * sin(PI * x)))
    }
    const ridge = section('pockets', 8, 26, (u, v) => fold(u, v))
    for (const [j, line] of ridge.entries())
      for (const [i, v] of line.entries()) {
        b.uv[2 * v.id] = 1.077 + (index ? 0.22 : 0) + 0.002 * i
        b.uv[2 * v.id + 1] = 0.045 + 0.0042 * j
        b.occlusion[v.id] = min(0.96, 0.16 + 0.67 * bell(j / 4) + 0.72 * bell((i - 6) / 1.1))
      }
    for (const x of [0.08, 0.94]) {
      section('pockets', 26, 3, (v, u) => fold(x, v, -u * 4.43))
      welt(26, (v, q, l) => fold(x + 0.065 * q, v, l), 2.34, 0.17)
    }
    if (index) button(flaps[index], 0.5, 0.35, 0.00417, 1.27)
  }
  // Leather keepers curl around the rail, with a folded return on
  // each end so that the straps remain attached in an oblique view.
  for (const [index, x] of [
    [0, 0.805],
    [1, 0.195],
  ]) {
    section('straps', 8, 10, (u, v) =>
      flaps[index](x + 0.124 * (u - 0.5), 0.925 + 0.13 * sin(v * PI), 3 + index * 1.4 + 3.92 * cos(v * PI)),
    )
  }
}
