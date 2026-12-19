// A dropped-shoulder tour jersey with a shallow front tuck. Measurements are
// millimetres in the fitting pose, scaled to the neck-to-waist distance.
import {plaidContour} from './plaidMini-waist.ts'
import {Quaternion, Vector3} from 'three'
import {bodyColliders} from '../cloth-contact.ts'
import {yokeEase} from './yoke.ts'
import {shoulderHeight} from '../jacket-builder.ts'
import {grid, mix, smooth, bell, crease, settle, tape} from '../sand-finish.ts'
import type {GridPanel, NightBody, NightBuilder, NightCut, NightFrame, NightItem} from '../../types/B17.ts'
import type {TourTeeRegions} from '../../types/B19.ts'

const {PI, cos, sin, sqrt} = Math
function jersey(name: string, fit: Record<string, number> = {}) {
  return {
    name,
    fabric: 'jersey',
    color: '#25272a',
    fit,
    material: {roughness: 0.94, weaveTiling: 18, weaveContrast: 0.16, weaveNormalStrength: 0.42},
  }
}
export const regions = {
  whole: jersey('Whole', {ease: 0, length: 100}),
  front: jersey('Printed front'),
  back: jersey('Back'),
  sleeves: jersey('Sleeves', {length: 100}),
  collar: {name: 'Ribbed collar', fabric: 'rib', color: '#202023', material: {weaveTiling: 8, weaveContrast: 0.14}},
  trim: jersey('Folded edges'),
}

export function cut(b: NightBuilder, body: NightBody, frame: NightFrame, item: NightItem): void {
  const joint = (name: string) => new Vector3().fromArray(frame.joints, body.jointNames.indexOf(name) * 3)
  const mm = (joint('neck_01').y - b.waist) / 329
  const {whole, sleeves} = item.regions as unknown as TourTeeRegions
  const ease = whole.fit.ease * 0.5
  const drop = (whole.fit.length - 100) * 2.1
  const yoke = yokeEase(frame.positions, b.waist, mm)
  const crown = shoulderHeight(body, frame, b.waist, mm) + 12
  const atHip = plaidContour(body, frame, b.waist)
  const parts: GridPanel[] = [],
    finish: (() => void)[] = []
  const n = 44,
    low = 54,
    cap = 40,
    neck = 16,
    runs = 32
  for (const sign of [1, -1]) {
    const hand = sign === 1 ? '_l' : '_r'
    const arm = joint('upperarm' + hand),
      elbow = joint('lowerarm' + hand)
    const shoulder = (sign * arm.x) / mm
    for (const face of [1, -1]) {
      const front = face === 1,
        flip = face !== sign
      const panel = grid(
        b,
        front ? 'front' : 'back',
        n,
        low + cap,
        (u: number, v: number, i: number, j: number) => {
          const a = (u * PI) / 2,
            r = sin(a),
            s = cos(a),
            t = Math.max(0, (j - low) / cap)
          // The half tuck rises between two diagonal breaks. Keep pressure on
          // the front waistband, with more length pooled at the back and sides.
          const release = smooth((u - 0.22) / 0.78)
          const hem =
            (front ? -87 - 70 * release : -157 - 12 * s * s) -
            drop +
            s * (front ? 3.2 * sin(9 * sign * u + 0.9) + 1.4 * sin(14 * sign * u - 0.4) : 2 * sin(11 * sign * u))
          const h = mix(hem, 140, Math.min(1, j / low))
          const mid = 21 + 17 * smooth((h + 50) / 120) - 23 * smooth((h - 62) / 78)
          const slack = smooth((h + 55) / 66)
          const span = shoulder + 13 - 6 * bell((h - 11) / 110) + ease + slack * 1.4
          const chest = 172 + 11 * bell((h - 153) / 86) + 8 * bell((h - 10) / 51) - slack * 4.5 * bell((h - 75) / 101)
          const back = -72 - 26 * yoke.back * smooth((h - 10) / 130) - 6 * smooth((h + 31) / 127) + 6 * slack
          const depth = mix(
            mid,
            (front ? chest : back) + face * ease,
            sqrt(1 - r ** (front ? 3.1 - 1.19 * slack : 2.55)),
          )
          const p = new Vector3(span * r, h, depth)
          // The lower edge returns to the hip on the far side of the roll.
          // The waist chain lives in the same hip coordinate system.
          if (h < 12) {
            const hemBlend = smooth((12 - h) / 119)
            const angle = front ? a : PI - a
            const {x, z} = atHip(angle, -h * mm)
            const gap = 13 + 0.5 * ease + (front ? 6 * s : -1.5 * s)
            p.x = mix(p.x, x / mm + gap * r, hemBlend)
            p.z = mix(p.z, z / mm + face * gap * s, hemBlend)
            if (front) {
              // Roll the cloth back under itself in a single curve. At the
              // edge the hem follows the skirt. Above the tuck the weight
              // rolls forward before returning to the hanging front panel.
              const d = h - hem
              const turn = smooth((0.59 - u) / 0.47) * smooth((12 - h) / 27)
              const apron = depth + 15 * bell((d - 26) / 42)
              const returnZ = z / mm + (13 + 0.5 * ease) * s
              p.z = mix(p.z, mix(apron, returnZ, Math.exp(-d / 9)), turn)
            }
            if (!front) p.z += 1.8 * smooth((-h - 148) / 22) * s
          }
          if (t) {
            const opening = (Math.min(1, i / neck) * PI) / 2,
              across = Math.max(0, (i - neck) / (n - neck))
            const x = 73 * sin(opening) + (shoulder + 18 - 73) * across
            // Keep the yoke above the deltoids and bridge the shoulder blades before
            // the contact pass. Deeply buried panels can snap to the chest instead.
            const y =
              mix(335 + yoke.back * Math.max(0, crown - 325), crown - 9 + 9 * yoke.back, across) -
              (front ? 36 : 21) * cos(opening)
            const z = 4 + face * (front ? 92 : 71) * cos(opening)
            const sleeve = smooth((u - 0.38) / 0.62)
            p.x = mix(p.x, x, t) + 3 * sin(PI * t) * sleeve
            p.y = mix(h, y, mix(t, 0.5 - 0.5 * cos(PI * t), sleeve))
            p.z = mix(p.z, z, t) + face * sin(PI * t) * mix(front ? 23 : 6 + 36 * yoke.back, 68 + ease * 0.42, sleeve)
          }
          return new Vector3(sign * p.x * mm, b.waist + p.y * mm, p.z * mm)
        },
        flip,
      ) as unknown as GridPanel
      // Use the unwrinkled cutting pattern to register the print. Stitches
      // travelling round a bend carry the ink with them, including the part
      // that rolls under at the tuck.
      if (!front) {
        for (const row of panel) {
          const width = b.uv[2 * row[n].id]
          for (const node of row) b.uv[2 * node.id] -= width
        }
      } else
        for (const row of panel)
          for (const [i, node] of row.entries()) {
            const u = i / n,
              x = sign * u,
              h = (node.p.y - b.waist) / mm
            const edge = (panel[0][i].p.y - b.waist) / mm
            const across = x * (265 - 42 * u + 10 * u * u)
            const under = smooth((70 - h) / 140)
            b.uv[2 * node.id] = 0.001 * (across + under * (3 * sin(14 * x) - 3 * x))
            b.uv[2 * node.id + 1] =
              0.001 * (h + under * (-81 - drop - edge) + 2 * sin(9 * x + h * 0.013) + 3.6 * sin(5 * x + h * 0.009))
          }
      panel.fold = (u, v, p) => {
        const x = p.x / mm,
          h = (p.y - b.waist) / mm
        const around = front ? u : 2 - u,
          k = around * sign
        const lift = h + drop
        const tension = lift + 58 + 71 * smooth((around - 0.34) / 0.76) + 6 * sin(9 * k + 0.3) + 4 * sin(3 * k)
        const drag = lift + 9 + 79 * smooth((around - 0.22) / 1.09) + 9 * sin(k * 4)
        const side = smooth((around - 0.32) / 0.57)
        const underarm = Math.abs(x) - 143 + 0.21 * (h - 154)
        // Two uneven ridges: the lower return draws inward and the looser
        // upper fold fades before the side seam.
        const roll =
          (16 - 4 * side) * crease(-tension / 13) * smooth((around - 0.29) / 0.3) +
          (6 + 10 * side) * crease(-(drag + 6) / 15) * bell((around - 1.04) / 0.63)
        const sideRoll = bell((around - 1.03) / 0.32) * (5.4 * crease((drag + 15) / 15) - 5 * bell((drag - 6) / 10))
        const grip = front
          ? bell((lift + 45) / 49) *
            bell(u / 0.51) *
            (4.3 * crease((x - 32 + 0.39 * (lift + 62)) / 19) +
              4 * crease((x + 46 - 0.74 * (lift + 33)) / 21) +
              2.1 * crease((x + 85 - 0.31 * (lift + 49)) / 12))
          : 0
        const seam = bell((u - 0.78) / 0.26) * bell((h - 60) / 174)
        const fan = bell((h - 213) / 106)
        const draw = front
          ? bell((lift + 18) / 55) *
            bell((x + 3) / 92) *
            (5.2 * crease((lift + 26 + 0.56 * x) / 18) + 4.5 * crease((lift + 6 - 0.45 * x) / 16))
          : 0
        // The thrown sleeve draws a fan toward the tuck. The second
        // crease dies into the thicker bundle at the side.
        const weight = bell((lift - 20) / 102) * smooth((lift + 60) / 58)
        const gather =
          weight *
          (6.5 * crease((around - 0.92 + 0.0018 * lift - 0.05 * sign) / 0.095) +
            5 * crease((around - 1.12 + 0.0016 * lift + 0.05 * sign) / 0.072))
        const pressed =
          2.4 * bell((1 - u) / 0.065) * bell((lift + 124) / 40) -
          1.6 * bell((1 - u) / 0.025) * smooth((136 - h) / 20) * smooth((h + 34) / 40)
        return (
          roll +
          sideRoll +
          (grip + draw) * smooth(v / 0.092) +
          gather +
          pressed +
          seam *
            (3.3 * sin(23 * u + h * 0.024 + sign) +
              2.4 * sin(40 * u + h * 0.051) +
              4.7 * crease((u - 0.61 - 0.001 * (h - 111) - 0.031 * sign) / 0.09)) +
          fan * (3.8 * crease((underarm - 10 * sign) / 19) + 2.6 * crease((underarm - 25) / 17)) +
          bell((h - 292) / 68) *
            bell((u - 0.52) / 0.28) *
            (2.4 * sin(26 * u + h * 0.029 + sign) + 0.8 * sin(54 * u - h * 0.045))
        )
      }
      parts.push(panel)

      const sleeve = grid(
        b,
        'sleeves',
        cap,
        runs,
        (u: number, v: number, i: number, j: number) => {
          const root = panel[low + i][n].p
          if (!j) return root.clone()
          const a = u * PI,
            c = -cos(a)
          const end =
            shoulder +
            ((sign * elbow.x) / mm - shoulder) * 0.703 * sleeves.fit.length * 0.01 +
            18 * c -
            face * 16 * sin(a)
          const x = mix((sign * root.x) / mm, end, v)
          const shoulderT = (x - shoulder) / ((sign * elbow.x) / mm - shoulder)
          const center = arm.clone().lerp(elbow, shoulderT)
          const y =
            center.y +
            mm *
              (-33 + (72 + ease * 0.36) * c - 8 * v ** 3 * smooth(c + 0.3) - 3 * sin(5.4 * v + 0.34 * sign) * (1 - c))
          // Gravity pulls the lower opening into an oval. Let the front lip
          // finish slightly further up the arm than the underside.
          const z = center.z + mm * (face * (52 + ease * 0.29 + 11 * c) * sin(a) + 2)
          const out = 1 - (1 - v) ** 2
          return new Vector3(sign * x * mm, mix(root.y, y, out), mix(root.z, z, out))
        },
        !flip,
      ) as unknown as GridPanel
      sleeve.fold = (u, v, p) => {
        const x = (sign * p.x) / mm - shoulder
        const c = -cos(PI * u)
        const under = bell((u - 0.37) / 0.32)
        const ridge = x - 85 - 68 * c + sign * 9 + 6 * sin(c * 5)
        const slack = x - 60 - 48 * c - 13 * sign
        return (
          1.9 * crease((v - 0.075) / 0.044) +
          smooth(v / 0.16) *
            ((12 * crease(ridge / 12) + 6 * crease(slack / 12)) * under * (1 - 0.9 * v ** 3) +
              3.1 * crease((c + 0.67 + 0.1 * v) / 0.14) * (1 - 0.7 * v ** 4) +
              1.4 * sin(10 * u + sign + v * 1.6) +
              3.7 * crease((c + 0.37 + 0.15 * sign - 0.36 * v) / 0.19) * bell((v - 0.61) / 0.31) +
              2 * bell((v - 0.18) / 0.14) * sin(27 * u + 5 * v + sign))
        )
      }
      parts.push(sleeve)
      finish.push(() => {
        const side = flip ? -1 : 1
        for (const row of panel)
          for (const [i, node] of row.entries()) {
            const h = (node.p.y - b.waist) / mm
            const shadow =
              0.45 * bell((i - 42) / 1.54) * smooth((h - 125) / 30) +
              0.58 * bell((h - 118) / 86) * smooth((i - 22) / 18) +
              0.24 * bell((h + 74) / 16)
            b.occlusion[node.id] = Math.min(0.74, b.occlusion[node.id] + shadow)
          }
        for (const [j, row] of sleeve.entries())
          for (const [i, node] of row.entries()) {
            b.occlusion[node.id] = Math.min(
              0.93,
              b.occlusion[node.id] + 0.87 * bell(i / 17) + 0.51 * bell((j - 1) / 1.62) * bell((i - 23) / 14),
            )
          }
        tape(b, 'collar', panel.at(-1)!.slice(0, neck + 1), 16, -side)
        tape(b, 'trim', panel[0], 12, side)
        tape(b, 'trim', sleeve.at(-1)!, 14, side)
        tape(
          b,
          'trim',
          panel.slice(low).map(row => row[n]),
          4.6,
          side,
          false,
          0.63,
        )
        if (front) tape(b, 'trim', panel.at(-1)!.slice(neck), 2, side, false)
      })
    }
  }
  settle(b, parts, bodyColliders(body, frame)[0].tree, 0.009)
  for (const fn of finish) fn()
}
// Give the jersey enough room over the sheer long-sleeved underpinning.
export const clearance = 0.0068

export {finish} from './tourTee-print.ts'

// When the arm lowers, the hanging lower half of the sleeve is compressed
// into the axilla. Carry this excess down the inner arm. Keep the cuff on
// the upper arm swing, independent of the elbow twist and nearest skin.
export function pose(
  cut: NightCut,
  ref: NightFrame,
  frame: NightFrame,
  body: NightBody,
  positions: Float32Array,
): void {
  const joint = (model: NightFrame, name: string) =>
    new Vector3().fromArray(model.joints, body.jointNames.indexOf(name) * 3)
  const spine = 'spine_03',
    index = 4 * body.jointNames.indexOf(spine)
  const q = new Quaternion()
    .fromArray(frame.rotations, index)
    .multiply(new Quaternion().fromArray(ref.rotations, index).invert())
  const inverse = q.clone().invert(),
    pivot = joint(frame, spine),
    origin = joint(ref, spine)
  const mm = (joint(ref, 'neck_01').y - origin.y) / 356
  const local = (p: Vector3) => p.sub(pivot).applyQuaternion(inverse).divideScalar(mm)
  const neutral = (p: Vector3) => p.sub(origin).divideScalar(mm)
  const sleeve = (side: string) => {
    const root = neutral(joint(ref, 'upperarm_' + side))
    const arm = local(joint(frame, 'upperarm_' + side))
    const rest = neutral(joint(ref, 'lowerarm_' + side))
      .sub(root)
      .normalize()
    const axis = local(joint(frame, 'lowerarm_' + side))
      .sub(arm)
      .normalize()
    return {
      root,
      arm,
      axis,
      rest,
      sine: -axis.y,
      drop: smooth((-axis.y - 0.12) / 0.64),
      tight: smooth((-axis.y - 0.58) / 0.37),
    }
  }
  const left = sleeve('l'),
    right = sleeve('r')
  if (!(left.drop || right.drop)) return
  const p = new Vector3(),
    r = new Vector3(),
    e = new Vector3()
  for (let i = 0; i < positions.length; i += 3) {
    const sign = cut.positions[i] < 0 ? -1 : 1
    const {root, arm, axis, rest, sine, drop, tight} = sign > 0 ? left : right
    if (!drop) continue
    neutral(r.fromArray(cut.positions, i))
    const x = sign * r.x,
      h = r.y - 27
    const side = smooth((x - 82) / 76)
    if (!side) continue
    local(p.fromArray(positions, i))
    const span = sign * root.x + 14,
      reach = x - span
    // Let the lower sleeve turn about a soft corner at the armpit.
    // This keeps the underarm and torso on opposite sides of the fold.
    const wall = 140 - 5 * tight
    const axial = Math.max(0.105, Math.abs(axis.x))
    const press = smooth((h + 95) / 148)
    const corner = smooth((h - 54) / 70)
    const opening = wall + reach * axial
    const rise = 0.5 * (h - 156 + sqrt((h - 156) ** 2 + 150))
    const arc = smooth((x - 120) / 110)
    e.copy(r)
    e.x = sign * mix(x, mix(wall + reach * 0.56, opening, corner), press)
    e.x += sign * rise * sine * (0.27 + 0.33 * arc) * smooth((x - 119) / 66)
    e.y -= sine * (0.5 * (reach + sqrt(reach * reach + 64)) + 0.25 * rise * arc) * corner
    e.y += sine * (26 - 0.4 * rise) * smooth((x - 210) / 90)
    // Follow the actual shoulder-to-elbow line in depth, preserving
    // the front/back of the cloth as the shoulder rolls forward.
    const travel = (arm.y - e.y) / Math.max(0.45, sine)
    const shell = r.z - root.z - (x - sign * root.x) * rest.z
    const line = arm.z + axis.z * travel + shell * (1 + 0.13 * tight)
    e.z = mix(e.z + (arm.z - root.z) * smooth((h + 37) / 252), line, corner * smooth((x - 146) / 86))
    p.lerp(e, drop * side * smooth((h + 100) / 91))
    // A resting forearm gathers the overhang above the hip.
    const hip =
      smooth((-h - 12) / 85) * smooth((x - 127) / 46) * smooth((-21 - r.z) / 23) * smooth((sine - 0.85) / 0.12)
    p.x -= sign * (14 + 5 * bell((h + 82) / 42)) * hip
    p.y += 35 * hip
    p.z -= 8 * hip
    p.multiplyScalar(mm).applyQuaternion(q).add(pivot).toArray(positions, i)
  }
}
