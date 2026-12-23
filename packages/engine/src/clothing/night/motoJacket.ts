// Open, asymmetric double rider. The two facings, pocket welts and belt
// ends are attached after the shell relaxes, in the fitted panels' frames.
import {Quaternion, Vector3} from 'three'
import type {GridPanel, MotoRegions, NightBody, NightBuilder, SurfacePoint} from '../../types/night-outerwear.ts'
import type {NightPoseCut, NightPoseFrame} from '../../types/night.ts'
import type {NightFrame, NightItem} from '../../types/night-outerwear.ts'
import {shoulderHeight} from '../jacket-builder.ts'
import {bodyColliders} from '../cloth-contact.ts'
import {grid, mix, smooth, bell, crease, settle} from '../sand-finish.ts'
import {finishFront, finishBack, finishSleeve, finishShoulder} from './moto-trim.ts'
export {finish} from './moto-leather.ts'

const {PI, abs, sin, cos, min, max} = Math
const leather = (name: string, roughness: number, fit: Record<string, number | boolean> = {}, color = '#232325') => ({
  name,
  fit,
  fabric: 'leather',
  color,
  material: {roughness, weaveContrast: 0.07, weaveTiling: 9, weaveNormalStrength: 0.32},
})
export const regions = {
  whole: leather('Whole', 0.55, {length: 100, ease: 0, belted: true}),
  body: leather('Shell', 0.56),
  sleeves: leather('Sleeves', 0.55, {ease: 0, length: 100}),
  lapels: leather('Collar and lapels', 0.52),
  belt: leather('Belt and keepers', 0.53),
  welts: leather('Facings and pockets', 0.55, {}, '#161618'),
  thread: leather('Topstitching', 0.72, {}, '#333134'),
  hardware: leather('Antique nickel', 0.34, {}, '#a29e96'),
}
Object.assign(regions.hardware.material, {metalness: 0.91, weaveContrast: 0, weaveNormalStrength: 0})
/** The metal keeps its color when the leather is dyed. */
export const keeps = ['hardware']
const matte = {material: {color: '#323235', roughness: 0.64}}
/** The plain cut of the catalog: close to the body, without belt, epaulets and coin pocket. */
export const variants = {
  leatherJacket: {
    whole: {...matte, fit: {ease: -14, length: 107, belted: false}},
    body: matte,
    sleeves: {...matte, fit: {ease: -9, length: 98}},
    lapels: matte,
    belt: matte,
    welts: {material: {color: '#2a2a2c', roughness: 0.68}},
    thread: {material: {color: '#2c2c2e'}},
  },
}

// The long ridge of each compression fold runs obliquely around the arm.
// Let the ridges split and fade into the smoother underside and zip vent.
function compression(a: number, v: number, sign: number): number {
  const c = cos(a),
    s = sin(a),
    x = v * 410
  const cap = x + 40 * c + 13 * s + 8 * sin(2 * a + 0.7) + sign * 4
  const elbow = x + 15 * s - 21 * c + 11 * sin(3 * a + v * 6 + sign * 0.5)
  const wrist = x + 9 * c + 5 * sin(2 * a + v * 19) + sign * 9 * s
  const crown = 0.25 + 0.75 * smooth(0.56 - 0.68 * c)
  const front = 0.5 + 0.5 * s
  const ripple = sin(6 * a + 3 * sin(v * 9)) + sin(9 * a + 27 * v + cos(a * 5 + 19 * v))
  return (
    smooth(v * 28) *
    smooth((1 - v) * 12) *
    (crown * (9 * crease((cap - 12) / 13) + 7 * crease((cap - 40) / 9) + 5 * crease((cap - 65) / 16)) +
      (7.9 * crease((x - 102 + 27 * c - 9 * s + sign * 6) / 16) + 3.8 * crease((x - 121 + 19 * c - 14 * s) / 8)) *
        front +
      (4.4 * crease((elbow - 148) / 17) +
        7 * crease((elbow - 177) / 12) +
        6 * crease((elbow - 201) / 16) +
        4.3 * crease((elbow - 221) / 11) +
        3.3 * crease((elbow - 247) / 17)) *
        (0.36 + 0.64 * crown) +
      (3.7 * crease((wrist - 283) / 15) +
        5 * crease((wrist - 305) / 10) +
        3.8 * crease((wrist - 332) / 18) +
        3 * crease((wrist - 359) / 10)) *
        (0.3 + 0.7 * crown) +
      1.48 * ripple)
  )
}

// How far a fuller figure stands out of the block, by height above the waist in pattern mm. Leather
// bridges the ribs under a full bust and hangs from the widest point, so the room given at one height
// tapers slowly down to the hem and quickly up to the yoke. A figure inside the block gets none.
function figure(frame: NightFrame, waist: number, mm: number, shoulder: number) {
  const step = 8,
    low = -120,
    rows = 42,
    gap = 13
  const p = frame.positions,
    width = shoulder + 28
  const side = new Float32Array(rows),
    front = new Float32Array(rows),
    back = new Float32Array(rows)
  const each = (use: (k: number, x: number, h: number, z: number) => void) => {
    for (let i = 0; i < p.length; i += 3) {
      const h = (p[i + 1] - waist) / mm,
        x = abs(p[i]) / mm,
        k = Math.round((h - low) / step)
      if (k >= 0 && k < rows && x < (h > 90 ? shoulder * 0.92 : 330)) use(k, x, h, p[i + 2] / mm)
    }
  }
  const hang = (row: Float32Array) => {
    for (let k = rows - 2; k >= 0; k--) row[k] = max(row[k], row[k + 1] - step * 0.16)
    for (let k = 1; k < rows; k++) row[k] = max(row[k], row[k - 1] - step * 0.75)
    for (let pass = 0; pass < 3; pass++) {
      const copy = row.slice()
      for (let k = 0; k < rows; k++) row[k] = (copy[max(0, k - 1)] + 2 * copy[k] + copy[min(rows - 1, k + 1)]) / 4
    }
    return (h: number) => {
      const t = max(0, min(rows - 1.001, (h - low) / step)),
        i = Math.floor(t)
      return mix(row[i], row[i + 1], t - i)
    }
  }
  const center = (h: number) => 26 + 9 * bell((h - 13) / 107)
  const spanAt = (h: number) => width - 5 * bell((h - 13) / 107)
  each((k, x, h, z) => {
    if (abs(z - center(h)) < 70) side[k] = max(side[k], x + gap - spanAt(h))
  })
  const wide = hang(side)
  each((k, x, h, z) => {
    const r = x / (spanAt(h) + wide(h))
    if (r > 0.9) return
    const angle = Math.asin(r),
      waisted = bell((h - 13) / 107)
    if (z > center(h)) {
      const need = (z + gap - center(h) - 16 * sin(2 * angle)) / cos(angle)
      front[k] = max(front[k], need - (136 + 20 * bell((h - 147) / 90) - 9 * waisted))
    } else back[k] = max(back[k], (center(h) - z + gap) / cos(angle) - (118 - 5 * waisted))
  })
  return {side: wide, front: hang(front), back: hang(back)}
}

// A strong or long arm fills the sleeve before the torso fills the shell. Room along the arm in
// pattern mm, from 0 at the shoulder to 1 at the wrist, nothing for an arm the block already clears.
function sleeveRoom(frame: NightFrame, arm: Vector3, elbow: Vector3, wrist: Vector3, sign: number, mm: number) {
  const rows = 24,
    need = new Float32Array(rows + 1),
    p = frame.positions
  for (let i = 0; i < p.length; i += 3) {
    const x = p[i],
      t = (x - arm.x) / (wrist.x - arm.x)
    if (t < 0 || t > 0.94) continue
    const upper = sign * x < sign * elbow.x
    const from = upper ? arm : elbow,
      to = upper ? elbow : wrist
    const f = (x - from.x) / (to.x - from.x)
    const y = (p[i + 1] - mix(from.y, to.y, f)) / mm,
      z = (p[i + 2] - mix(from.z, to.z, f)) / mm
    if (Math.hypot(y, z) > 130 || (t < 0.12 && y < 0)) continue
    const k = Math.round(t * rows)
    need[k] = max(need[k], Math.hypot(y + 6, z) - (53 - 14 * t) - 24 * smooth(1 - t / 0.25))
  }
  for (let pass = 0; pass < 4; pass++) {
    const copy = need.slice()
    for (let k = 0; k <= rows; k++)
      need[k] = max(copy[k] * 0.96, (copy[max(0, k - 1)] + copy[k] + copy[min(rows, k + 1)]) / 3)
  }
  return (v: number) => {
    const t = max(0, min(rows - 0.001, v * rows)),
      k = Math.floor(t)
    return mix(need[k], need[k + 1], t - k)
  }
}

export function cut(b: NightBuilder, body: NightBody, frame: NightFrame, item: NightItem): void {
  const joint = (name: string) => new Vector3().fromArray(frame.joints, 3 * body.jointNames.indexOf(name))
  const mm = (joint('neck_01').y - b.waist) / 329
  const at = (x: number, h: number, z: number) => new Vector3(x * mm, b.waist + h * mm, z * mm)
  const {whole, sleeves} = item.regions as MotoRegions
  const belted = whole.fit.belted !== false
  // Close leather lies smooth: a loose jacket creases more.
  const creased = mix(0.3, 0.62, smooth((whole.fit.ease + 20) / 20))
  const ease = whole.fit.ease * 0.86,
    drop = (whole.fit.length - 100) * 3
  const crown = shoulderHeight(body, frame, b.waist, mm) + 10
  const room = figure(frame, b.waist, mm, (joint('upperarm_l').x - joint('upperarm_r').x) / 2 / mm)
  const panels: GridPanel[] = [],
    trim: (() => void)[] = []
  const lower = 64,
    cap = 40,
    cols = 44,
    neck = 20,
    rows = 112
  for (const sign of [-1, 1]) {
    const suffix = sign > 0 ? '_l' : '_r'
    const arm = joint('upperarm' + suffix),
      elbow = joint('lowerarm' + suffix),
      wrist = joint('hand' + suffix)
    const width = (sign * arm.x) / mm + 28 + ease
    const under = (arm.y - b.waist) / mm - 66
    const tip = (sign * wrist.x) / mm + 5 + 2.2 * (sleeves.fit.length - 100)
    const biceps = sleeveRoom(frame, arm, elbow, wrist, sign, mm)
    const frontBack: GridPanel[] = []
    let stand: SurfacePoint[] = []
    for (const front of [true, false]) {
      const side = front ? sign : -sign,
        n = front ? cols : cols + neck
      const shell = grid(
        b,
        'body',
        n,
        lower + cap,
        (u: number, v: number, i: number, j: number) => {
          const below = min(j / lower, 1),
            t = max(0, (j - lower) / cap)
          const opening = front ? 99 - 46 * smooth(below / 0.77) + 5 * sin(PI * below) + sign * 3 : 0
          const blend = front ? 1 : smooth(u * 2)
          const pit = mix(182, under, blend)
          const hem = -104 - drop - (front ? 28 : 0) * (1 - u) ** 1.4 + 4 * sin(PI * u)
          const h = mix(hem, pit, below)
          const waist = bell((h - 13) / 107)
          const span = width + 10 * (1 - below) ** 2 - 5 * waist + room.side(h)
          const angle = mix(Math.asin(opening / span), PI / 2, u)
          const r = sin(angle),
            depth = cos(angle)
          const center = 26 + 9 * waist
          const bust = bell((h - 147) / 90)
          const x = span * r
          const z =
            center +
            depth *
              (front
                ? 136 + 20 * bust + ease - 9 * waist + room.front(h)
                : -118 - 5 * (1 - below) ** 2 - ease + 5 * waist - room.back(h)) +
            (front ? 16 : 0) * sin(2 * angle)
          if (!t) return at(sign * x, h, z)
          // Half an elliptical armscye on each side of the shoulder seam.
          // The back has extra columns for the nape inside the neck turn.
          const shoulder = max(0, (i - (n - cols)) / cols),
            back = front ? 1 : min(1, i / neck)
          const sleeve = smooth((shoulder - 0.32) / 0.68)
          const height = crown + 17 * (1 - shoulder) + 3 * shoulder
          const high = mix(338, height, blend)
          const tx = 74 * back + shoulder * (width - 81)
          const ty = mix(t, 0.5 - 0.5 * cos(PI * t), sleeve)
          const tz = mix(-79, arm.z / mm, smooth(back))
          const radius = front ? 59 : -59 - min(9, 0.8 * biceps(0.25))
          const swell = sin(PI * t) * (front ? 11 : -20)
          const capDepth = mix(z, tz, t) + mix(swell, radius * sin(PI * t), sleeve)
          const inner = mix(z, tz, t ** 1.54) + swell * 0.54
          // Leave room for the turned neck and shoulder seams of a shirt.
          const bridge = (front ? 1 : -0.4) * 16 * bell((t - 0.83) / 0.23) * sin(PI * t) * 2.4 * (1 - sleeve)
          return at(sign * mix(x, tx, smooth(t)), mix(pit, high, ty), mix(inner, capDepth, sleeve) + bridge)
        },
        side < 0,
      )
      shell.fold = (u, v, p) => {
        const h = (p.y - b.waist) / mm
        const x = u * (front ? 218 : 316) + 4 * sin(h * 0.027 + 3 * u + sign)
        const fall = smooth((1 - v) * 10) * smooth(v * 9) * smooth((1 - u) * 8) * smooth(u * 12)
        const pull = bell((h - 165) / 95),
          sideFold = crease((x - (front ? 168 : 270) - h * 0.062) / 17)
        const flank = crease((x - (front ? 120 : 215) + 0.13 * h + 5 * sign) / 21)
        const creaseLine = crease((x - (front ? 63 : 118) - 0.128 * h) / 29)
        return (
          creased *
          fall *
          ((3 + 5 * pull) * sideFold +
            4 * flank +
            3 * creaseLine +
            4.2 * pull * crease((h - 98 - 0.51 * x + sign * 6) / 15) +
            1.02 * sin(x * 0.18 + h * 0.036 + sin(u * 8 + h * 0.023)) +
            (front ? 1.4 : 3) * sin(x * 0.057 + sin(h * 0.019 + sign) * 0.82))
        )
      }
      panels.push(shell)
      const sleeve = grid(
        b,
        'sleeves',
        cap,
        rows,
        (u: number, v: number, i: number) => {
          const root = shell[lower + i][n].p
          if (!v) return root.clone()
          const a = PI * u,
            x = mix((sign * root.x) / mm, tip, v)
          const d = sign * x * mm
          const center =
            x < (sign * elbow.x) / mm
              ? arm.clone().lerp(elbow, (d - arm.x) / (elbow.x - arm.x))
              : elbow.clone().lerp(wrist, (d - elbow.x) / (wrist.x - elbow.x))
          const radius =
            53 -
            14 * v +
            8 * smooth((whole.fit.ease + 16) / 16) * bell((v - 0.145) / 0.123) +
            4 * bell((v - 0.53) / 0.18) +
            biceps(v) +
            sleeves.fit.ease * 0.64 +
            ease * 0.26
          const fall = 10 - 4 * v + 3 * bell((v - 0.8) / 0.18)
          const y =
            center.y - mm * (fall + radius * cos(a) - 16 * bell((v - 0.104) / 0.138) * smooth((u - 0.28) / 0.55))
          const z =
            center.z +
            mm *
              (6 * smooth((v - 0.79) / 0.21) + (front ? 1 : -1) * (radius - 3 + 6 * smooth((v - 0.72) / 0.21)) * sin(a))
          const blend = smooth(v / 0.181)
          return new Vector3(d, mix(root.y, y, blend), mix(root.z, z, blend))
        },
        side > 0,
      )
      sleeve.fold = (u, v) => creased * compression((front ? 1 : -1) * u * PI, v, sign)
      panels.push(sleeve)
      frontBack.push(shell)
      trim.push(() => {
        for (const [j, row] of shell.entries())
          for (const [i, k] of row.entries()) {
            const u = i / n,
              h = (k.p.y - b.waist) / mm
            const shadow =
              0.46 * bell((j - lower) / 16) * bell((1 - u) / 0.19) +
              0.34 * bell((i - n) / 1.5) +
              0.25 * bell((j - 10) / 1.5) +
              (front ? 0.47 * bell((u - 0.15) / 0.24) * bell((h - 231) / 58) : 0)
            b.occlusion[k.id] = min(0.84, b.occlusion[k.id] + shadow)
          }
        for (const [j, row] of sleeve.entries())
          for (const [i, k] of row.entries()) {
            const shadow = 0.4 * bell(j / 1.8) + (0.24 + 0.52 * bell(j / 24)) * (1 - smooth(i / 28))
            b.occlusion[k.id] = min(0.86, b.occlusion[k.id] + shadow)
            b.uv[k.id * 2] = (mm * (185 - (62 * j) / rows) * i) / cap
            b.uv[k.id * 2 + 1] = (mm * 410 * j) / rows
          }
        finishSleeve(b, sleeve, front, side)
        if (front) finishFront(b, shell, sign, mm, belted)
        else stand = finishBack(b, shell, sign, neck)
      })
    }
    trim.push(() => finishShoulder(b, frontBack[0], frontBack[1], sign, stand, belted))
  }
  settle(b, panels, bodyColliders(body, frame)[0].tree, mix(0.0085, 0.013, smooth((whole.fit.ease + 16) / 16)))
  for (const finish of trim) finish()
}

// The belt belongs to the waist, even when a hand or thigh becomes its
// nearest surface. Fold the tails onto a raised lap about the keeper.
// Blend into the fitted sleeve only above the underarm seam.
export function pose(
  cut: NightPoseCut,
  ref: NightPoseFrame,
  frame: NightPoseFrame,
  body: NightBody,
  positions: Float32Array,
  item?: NightItem,
): void {
  const joint = (f: NightPoseFrame, name: string) =>
    new Vector3().fromArray(f.joints, 3 * body.jointNames.indexOf(name))
  const spine = joint(ref, 'spine_03'),
    pivot = joint(frame, 'spine_03')
  const bone = 4 * body.jointNames.indexOf('spine_03')
  const rotate = new Quaternion()
    .fromArray(frame.rotations, bone)
    .multiply(new Quaternion().fromArray(ref.rotations, bone).invert())
  const unit = (joint(ref, 'neck_01').y - spine.y) / 356
  const bend = (side: string) => {
    const arm = joint(frame, 'lowerarm_' + side)
      .sub(joint(frame, 'upperarm_' + side))
      .normalize()
    const thigh = joint(frame, 'calf_' + side)
      .sub(joint(frame, 'thigh_' + side))
      .normalize()
    return {lower: smooth((-arm.y - 0.49) / 0.49), sit: smooth((thigh.y + 0.82) / 0.74)}
  }
  const left = bend('l'),
    right = bend('r'),
    p = new Vector3(),
    current = new Vector3()
  // The side seam cannot fold in further than the hip or flank beside it. The limit is one distance
  // per height, so the layers of a seam move together and keep their thickness.
  const low = -400,
    rows = 100
  const profile = (from: Float32Array, top: number) => {
    const wide = new Float32Array(rows)
    for (let i = 0; i < from.length; i += 3) {
      p.fromArray(from, i).sub(spine).divideScalar(unit)
      const k = Math.round((p.y - low) / 8)
      if (k >= 0 && k < rows && p.y < top && abs(p.z + 28) < 90) wide[k] = max(wide[k], abs(p.x))
    }
    for (let k = 1; k < rows; k++) if (low + 8 * k > top) wide[k] = wide[k - 1]
    const near = wide.map((_, k) => max(...wide.subarray(max(0, k - 4), k + 5)))
    return near.map((_, k) => {
      const band = near.subarray(max(0, k - 5), k + 6)
      return band.reduce((sum, x) => sum + x, 0) / band.length
    })
  }
  const flank = profile(ref.positions, 190),
    shell = profile(cut.positions, 110)
  const room = (h: number) => {
    const t = max(0, min(rows - 1.001, (h - low) / 8)),
      k = Math.floor(t)
    return max(0, mix(shell[k], shell[k + 1], t - k) - 16 - mix(flank[k], flank[k + 1], t - k))
  }
  const end = -83 - 3 * (((item?.regions.whole.fit.length as number) ?? 100) - 100)
  for (let i = 0; i < positions.length; i += 3) {
    p.fromArray(cut.positions, i).sub(spine).divideScalar(unit)
    const sign = p.x < 0 ? -1 : 1,
      x = sign * p.x
    const {lower, sit} = sign > 0 ? left : right
    const weight = max(lower, sit) * smooth((221 - p.y) / 97) * smooth((240 - x) / 37)
    if (!weight) continue
    const front = smooth((p.z + 38) / 115),
      lap = sit * smooth((86 - p.y) / 170) * front
    const tail = max(0, end - p.y)
    const angle = sit * (sign < 0 ? 0.79 : 1.44)
    // The side seam compresses under the falling arm while the stiffer
    // fronts bridge the ribcage. Preserve the spacing of both zipper tapes.
    const pinch = lower * smooth((x - 87) / 112) * bell((p.z + 28) / 76)
    p.x += sign * (12 * lap - min(42 * pinch, room(p.y)))
    p.z += lap * (34 + tail * sin(angle)) + pinch * 14
    p.y += lap * (44 + tail * (1 - cos(angle)))
    p.multiplyScalar(unit).applyQuaternion(rotate).add(pivot)
    current.fromArray(positions, i).lerp(p, weight).toArray(positions, i)
  }
}
