import {CatmullRomCurve3, Vector3} from 'three'
import type {
  GridCell,
  GridPanel,
  NightBody,
  NightBuilder,
  NightCut,
  NightFrame,
  NightItem,
} from '../../types/night-outerwear.ts'
import type {HoodieRegions} from '../../types/night-tops.ts'
import {bodyColliders} from '../cloth-contact.ts'
import {shoulderHeight} from '../jacket-builder.ts'
import {bell, crease, grid, mix, settle, smooth, tape} from '../sand-finish.ts'

export {finish} from './hoodie-fleece.ts'

const {abs, cos, sin, PI, max, min, sqrt} = Math
const tau = 2 * PI
const fleece = (name: string, fit?: Record<string, number>) => ({
  name,
  fit,
  color: '#2a2c2c',
  fabric: 'jersey',
  physical: {weight: 370, warp: 74, weft: 58, shear: 32, bend: 41, damping: 46, friction: 65, thickness: 3.1},
  material: {weaveTiling: 14, weaveContrast: 0.052, weaveNormalStrength: 0.37, roughness: 0.91},
})
export const regions = {
  whole: fleece('Whole', {ease: 0, length: 100}),
  body: fleece('Body'),
  sleeves: {...fleece('Sleeves', {ease: 0, length: 100}), color: '#262828'},
  ribbing: {
    name: 'Cuffs and hem',
    fabric: 'rib',
    color: '#212323',
    physical: {weight: 470, warp: 79, weft: 46, shear: 36, bend: 47, damping: 50, friction: 72, thickness: 3.9},
    material: {roughness: 0.9, weaveContrast: 0.053},
  },
  hood: fleece('Hood', {height: 50}),
  pocket: {...fleece('Pocket', {scale: 100}), color: '#262727'},
  stitching: {...fleece('Seams'), color: '#232526'},
  cord: {name: 'Drawstrings', fabric: 'jersey', color: '#161818', fit: {length: 100}},
  hardware: {name: 'Eyelets and tips', fabric: 'satin', color: '#a3a19c', material: {metalness: 0.94, roughness: 0.24}},
}

// Coordinates in mm above the waist. Each front or back quarter shares
// the entire armhole edge with the corresponding half sleeve.
const width = 44,
  armhole = 32,
  neck = 17,
  under = 58,
  top = under + armhole
export function cut(b: NightBuilder, body: NightBody, frame: NightFrame, item: NightItem): void {
  const joint = (name: string) => new Vector3().fromArray(frame.joints, body.jointNames.indexOf(name) * 3)
  const mm = (joint('neck_01').y - b.waist) / 329
  const crown = shoulderHeight(body, frame, b.waist, mm) + 21
  const {whole, sleeves, hood, cord, pocket} = item.regions as HoodieRegions
  const ease = whole.fit.ease * 0.68
  // The block has room for a bust. On a flatter chest that room would stand out as one, so it is taken in.
  // On a fuller chest the front falls from it like a tent, instead of closing in below.
  const bust = chestDepth(frame, b.waist, mm)
  const roomFor = 36 - max(0, min(36, 156 - bust.depth)),
    beyond = bust.depth - 171
  const tent = (h: number, depth: number) =>
    beyond > 0
      ? max(0, bust.depth + 8 - (h < bust.height ? 0.1 * (bust.height - h) : 0.55 * (h - bust.height)) - depth)
      : 0
  // The hem band goes around wider hips together with the waistband of trousers, which it would squeeze.
  const hips = hipRoom(frame, b.waist, mm),
    lower = (h: number) => smooth((30 - h) / 110)
  const length = (whole.fit.length - 100) * 2.3
  // `pullover-contact.ts` indexes these four blocks of body, welt, sleeve and cuff.
  // Finishers may append details only after all 33,672 base points.
  const panels: GridPanel[] = [],
    finishers: (() => void)[] = []
  for (const sign of [-1, 1]) {
    const suffix = sign > 0 ? '_l' : '_r'
    const arm = joint('upperarm' + suffix),
      elbow = joint('lowerarm' + suffix),
      wrist = joint('hand' + suffix)
    const shoulder = (sign * arm.x) / mm + 24
    const halves: GridPanel[] = []
    for (const face of [1, -1]) {
      const front = face > 0,
        flip = sign !== face,
        side = flip ? -1 : 1
      const bodyPanel = grid(
        b,
        'body',
        width,
        top,
        (u: number, v: number, i: number, j: number) => {
          const a = (u * PI) / 2,
            r = sin(a),
            c = cos(a)
          // Extra cloth caught in the welt gathers differently on each side.
          const gather = 4.5 * cos(11 * a - 3 * sign * u) + 3.4 * sin(23 * a + sign * u) + 1.9 * sin(31 * a + u)
          const pocketLift = front ? bell((u - 0.54) / 0.22) * sin(PI * u) : 0
          const hem =
            -80 + 3 * pocketLift - face * 12 * c - length + c * gather + 2 * sin(PI * u) * sin(7 * u + 0.4 * sign)
          const h = mix(hem, 172, min(j / under, 1))
          const lift = smooth((h + 65) / 98)
          const chest = smooth((h - 46) / 151)
          // Volume held above the elastic. The rear hangs into a deeper
          // return than the front, where the doubled pouch stiffens the cloth.
          const fullness = bell((h + 49 + 7 * face * c + 2 * sign * u) / 31)
          const half =
            158 +
            2 * lift +
            11 * chest +
            16 * fullness +
            ease +
            18 * Math.exp((h - 172) / 15) -
            4.2 * bell((h - 9) / 45) +
            5 * bell((h - 87) / 60) +
            0.6 * hips.side * lower(h)
          const mid = 11 + 7 * lift - 24 * chest
          const block = 143 + 4.5 * fullness + roomFor * bell((h - 139) / 69) + 3 * bell((h - 38) / 47)
          const depth = front
            ? block + max(tent(h, block), hips.front * lower(h))
            : -72 + 5 * lift - 29 * chest - 35 * bell((h + 43) / 23) - 9 * bell((h - 25) / 48) - hips.back * lower(h)
          const shape = sqrt(1 - r ** (2.42 + (front ? 1.05 * bell((h - 145) / 90) : 0.2)))
          const p = new Vector3(r * half, h, mix(mid, depth + face * ease, shape))
          if (j > under) {
            const t = (j - under) / armhole,
              k = (min(1, i / neck) * PI) / 2,
              l = max(0, (i - neck) / (width - neck))
            const neckX = 82 * sin(k) + l * (shoulder - 82)
            const neckY = mix(351, crown, l) - (front ? 64 : 20) * cos(k) + 1.8 * sin(PI * l)
            const neckZ = 5 + face * (front ? 94 : 79) * cos(k)
            const sleeve = smooth((u - 0.54) / 0.46)
            p.x = mix(p.x, neckX, t) - 3.8 * sin(PI * t) * sleeve
            p.y = mix(h, neckY, mix(t, 0.5 - 0.5 * cos(PI * t), sleeve))
            p.z = mix(p.z, neckZ, t) + face * sin(PI * t) * mix(front ? 6 : 20, 62 + ease * 0.5, sleeve)
          }
          return new Vector3(sign * p.x * mm, b.waist + p.y * mm, p.z * mm)
        },
        flip,
      )
      bodyPanel.fold = (u, v, p) => {
        const h = (p.y - b.waist) / mm,
          r = abs(p.x / mm)
        const edge = h + length + 80 + 12 * face * cos((u * PI) / 2)
        const across = face * (1 - u)
        const selvedge = bell((across + 0.35) / 0.36)
        const roll = h + length - 16 - 90 * across + sign * 4
        const pull = r - 110 - 0.13 * h - 42 * bell((h + 65 + sign * 5) / 58) + sign * 4
        const arc = bell((h - 34) / 106)
        // Only the seam pinches and short-range compression are authored.
        // The coarse fitting pass retains control of the larger drape.
        return (
          smooth(edge / 8) *
          (5 * bell((edge - 14) / 11) +
            3.2 * bell(edge / 21) * cos(26 * u + edge * 0.06) +
            3.7 * bell(edge / 34) * cos(17 * u - 0.038 * edge) +
            2.2 * crease((edge - 35 - 9 * sin(6 * u) + sign * 3 * u) / 10) * bell((u - 0.46) / 0.24) +
            selvedge * (15.5 * crease(roll / 16) - 13 * bell((roll + 19) / 14)) +
            (front ? 11.6 : 3.5) * crease(pull / 10) * arc +
            2.4 * crease((pull - 21 - sign * 4) / 11) * arc +
            2.5 * crease((r - 130 + 0.26 * (h - 312)) / 11) * bell((h - 303) / 36) +
            bell((h - 190) / 49) * 1.8 * crease((r - 158 + 0.14 * (h - 190)) / 11) +
            (!front ? 3.8 * bell((h - 106) / 112) * cos((11 + sign) * u + 0.009 * h) * sin(PI * u) : 0))
        )
      }
      panels.push(bodyPanel)
      halves.push(bodyPanel)

      // The pouch blouses over a narrower welt, slightly higher at the back.
      const welt = grid(
        b,
        'ribbing',
        width,
        10,
        (u: number, v: number, i: number) => {
          const root = bodyPanel[0][i].p,
            a = (u * PI) / 2
          // Draw in the elastic over the seat and abdomen. Leave a little
          // extra ease for the front pockets just ahead of the side seam.
          const taper = front ? 7 * smooth((u - 0.65) / 0.35) : 7 * smooth((u - 0.21) / 0.53)
          const gather = front ? 16 * (1 - smooth((u - 0.24) / 0.3)) : 3 + 7 * (1 - smooth(u / 0.47))
          const lift = front ? 10 * bell((u - 0.54) / 0.22) * sin(PI * u) : 0
          const end = new Vector3(
            sign * (175.6 - taper + ease + length * 0.15 + hips.side) * sin(a) * mm,
            b.waist +
              (-121 - 15 * face * cos(a) + lift - length + 1.6 * cos(a * 8) + 3.5 * sin(PI * u) * sin(3 * a + sign)) *
                mm,
            mm *
              (21 +
                face *
                  (122 - gather + ease + length * 0.1 + (front ? hips.front : hips.back)) *
                  sqrt(1 - sin(a) ** 2.45)),
          )
          return end.lerp(root, v)
        },
        flip,
      )
      welt.fold = (u, v) =>
        -(3.5 + 1.1 * cos(u * PI)) * sin(PI * v) +
        0.52 * bell((v - 0.1) / 0.1) +
        1.45 * sin(24 * u + sign * 4 * u + 2 * v) * sin(PI * v) * cos((PI * u) / 2)
      panels.push(welt)

      const tip = (sign * wrist.x) / mm + 17 + (sleeves.fit.length - 100) * 2
      const join = tip - 48,
        count = 104
      const fullness = 5 + sleeves.fit.ease * 0.56 + ease * 0.28
      const sleeve = grid(
        b,
        'sleeves',
        armhole,
        count,
        (u: number, v: number, i: number) => {
          const root = bodyPanel[under + i][width].p
          const x = mix((sign * root.x) / mm, join, v)
          const t = min(1, max(0, (x - (sign * arm.x) / mm) / ((sign * (wrist.x - arm.x)) / mm)))
          const center = arm
            .clone()
            .lerp(elbow, min(1, 2 * t))
            .lerp(wrist, max(0, 2 * t - 1))
          const a = PI * u,
            cy = -cos(a),
            cz = face * sin(a)
          const drop = 2 - 5.5 * bell((v - 0.32) / 0.26) - 6.5 * bell((v - 0.82) / 0.16),
            blend = smooth(v / 0.36)
          const radius =
            59 -
            22 * v +
            fullness +
            4.1 * bell((v - 0.32) / 0.132) +
            2.9 * bell((v - 0.91) / 0.062) -
            3 * bell((v - 0.81) / 0.13)
          const turn = smooth((v - 0.94) / 0.06)
          const y =
            mix(center.y / mm - drop + cy * radius, wrist.y / mm + 4 + cy * 29, turn) + 2 * bell((v - 0.11) / 0.19)
          const z = mix(center.z / mm + (radius - 3) * cz, wrist.z / mm + cz * 36, turn)
          return new Vector3(
            sign * x * mm,
            mix(root.y, y * mm, blend) + 8.9 * mm * (1 - Math.exp(-v / 0.028)) * (1 - blend) * bell(u / 0.36),
            mix(root.z, z * mm, blend),
          )
        },
        !flip,
      )
      sleeve.fold = (u, v) => {
        const a = PI * u,
          c = -cos(a),
          s = face * sin(a)
        const x = v * 376,
          diagonal = x - (60 + sign * 10) * c + 4 * sin(3 * a + 0.5 * sign)
        const elbow = x + 24 * c + 12 * sin(2 * a + sign * 0.48 + v * 7) + 14 * s
        const roll = x - 7 * c + 6 * sin(3 * a + sign * 0.2 + 6 * v)
        const cuffPinch = bell((v - 0.89) / 0.14)
        return (
          smooth(v / 0.07) *
          smooth((1 - v) / 0.042) *
          ((11.7 - sign) * crease((diagonal - 59 + 3 * sign) / 16) * bell((u - 0.47) / 0.4) +
            (2 - sign) * crease((diagonal - 26) / 9) * bell((u - 0.4) / 0.24) +
            (4 - sign) * crease((diagonal - 111 + 17 * s) / 10) * bell((u - 0.71) / 0.31) +
            (5.3 + 0.8 * sign) * crease((elbow - 151 - 11 * sign) / 14) * bell((u - 0.84) / 0.35) +
            (6.5 + sign) * crease((elbow - 182 - 6 * sign) / 13) * bell((u - 0.43) / 0.26) +
            5.5 * crease((roll - 218 - 12 * sign) / 11) * bell((u - 0.29) / 0.3) +
            (5.8 - sign) * crease((x + 35 * c - 256 + 6 * sign) / 11) * bell((u - 0.41) / 0.23) +
            (3 + sign) * crease((x + 11 * c - 295 + 15 * sign) / 10) * bell((u - 0.53) / 0.26) +
            3 * crease((x + 22 * c - 276 + 12 * sign) / 8) * bell((u - 0.39) / 0.23) +
            5.8 * crease((elbow - 238) / 14) * bell((u - 0.76) / 0.32) +
            cuffPinch *
              ((3 + sign) * crease((roll - 309 + 8 * sign) / 11) +
                6.1 * crease((roll - 346) / 14) +
                3.2 * sin(a * 6 + 2 * v) * sin(a)) +
            1.5 * cos(a * 5) * sin(v * PI))
        )
      }
      panels.push(sleeve)
      const cuff = grid(
        b,
        'ribbing',
        armhole,
        10,
        (u: number, v: number, i: number) => {
          const edge = tip - 10.1 * bell(u / 0.38)
          const p = new Vector3(
            sign * edge * mm,
            wrist.y + 2 * mm - 28 * mm * cos(PI * u),
            wrist.z + face * 35 * mm * sin(PI * u),
          )
          return sleeve[count][i].p.clone().lerp(p, v)
        },
        !flip,
      )
      cuff.fold = (u, v) => -1.2 * sin(PI * v) + 0.56 * bell((v - 0.91) / 0.11)
      panels.push(cuff)
      finishers.push(() => {
        for (const [j, row] of bodyPanel.entries())
          for (const [i, point] of row.entries()) {
            const shade =
              0.47 * smooth((i - 23) / 19) * bell((j - under) / 20) +
              0.48 * bell((i - width) / 1.53) +
              0.21 * bell((j - top) / 1.9) +
              0.32 * bell((j - 58) / 12) * bell((i - 36) / 7) +
              (!front ? 0.31 * bell((j - 18) / 8) * bell((i - 29) / 11) : 0) +
              (front ? 0.4 * bell((j - 37) / 11) : 0.12 * bell((j - 15) / 9)) +
              0.23 * bell(j / 3) +
              (!front ? 0.31 * bell((j - top) / 20) * bell(i / 27) : 0)
            b.occlusion[point.id] = min(0.92, b.occlusion[point.id] * 1.19 + shade)
          }
        for (const [j, row] of sleeve.entries())
          for (const [i, point] of row.entries()) {
            const shade =
              (0.32 + 0.49 * bell(j / 24)) * (1 - smooth(i / 20)) +
              0.17 * bell((i - 6) / 6) +
              0.52 * bell(j / 1.74) +
              0.34 * bell((j - count) / 2.2) +
              0.26 * bell(i / 1.3)
            b.occlusion[point.id] = min(0.92, b.occlusion[point.id] * 1.19 + shade)
          }
        for (const panel of [bodyPanel, welt, sleeve, cuff]) {
          for (const row of panel) for (const t of row) b.uv[2 * t.id] *= side
        }
        for (const part of [welt, cuff])
          for (const row of part)
            for (const [i, t] of row.entries()) {
              // Uniform wale count through the taper of the rib band.
              b.uv[2 * t.id] = b.uv[2 * part[5][i].id]
              const shade = part === welt ? 0.61 * bell((t.v - 0.037) / 0.013) : 0.27 * bell(t.v / 0.011)
              b.occlusion[t.id] = min(0.94, b.occlusion[t.id] + shade)
            }
        if (front)
          tape(
            b,
            'stitching',
            bodyPanel.slice(0, under + 1).map(row => row[width]),
            3,
            side,
            false,
            0.34,
          )
        flatlock(b, sleeve[0], side)
        flatlock(b, sleeve[count], side)
        // Press the underarm seam toward the front sleeve. The folded
        // allowance sits off the contact line when the elbow drops.
        if (front)
          tape(
            b,
            'stitching',
            sleeve.map(row => row[2]),
            3.4,
            side,
            false,
            0.16,
          )
        ribEdge(b, cuff, true)
        ribEdge(b, welt, false)
        flatlock(b, welt.at(-1)!, side)
        if (front) tape(b, 'stitching', bodyPanel[top].slice(neck), 1.6, side, false)
      })
    }
    finishers.push(() => {
      pouch(b, halves[0], sign, mm, pocket.fit.scale)
      hoodHalf(b, halves, sign, mm, hood.fit.height, cord.fit.length)
    })
  }
  settle(b, panels, bodyColliders(body, frame)[0].tree, 0.006)
  for (const add of finishers) add()
}

/** How far the chest reaches to the front and where, in units of the block above the waist. */
function chestDepth({positions: p}: NightFrame, waist: number, mm: number): {depth: number; height: number} {
  let depth = 0,
    height = 0
  for (let i = 0; i < p.length; i += 3) {
    const h = (p[i + 1] - waist) / mm
    if (h < 90 || h > 190 || abs(p[i]) > 140 * mm || p[i + 2] <= depth * mm) continue
    depth = p[i + 2] / mm
    height = h
  }
  return {depth, height}
}

/** How much wider than the block the hips are where the hem band lies, in its units. */
function hipRoom({positions: p}: NightFrame, waist: number, mm: number): Record<'side' | 'front' | 'back', number> {
  let side = 156,
    front = 116,
    back = 81
  for (let i = 0; i < p.length; i += 3) {
    const x = abs(p[i]) / mm
    if (abs((p[i + 1] - waist) / mm + 120) > 12 || x > 260) continue
    side = max(side, x)
    front = max(front, p[i + 2] / mm)
    back = max(back, -p[i + 2] / mm)
  }
  // Wider hips also fill their trousers more, so the band gets a little room for the cloth.
  const room = (wider: number) => wider + min(wider, 9)
  return {side: room(side - 156), front: room(front - 116), back: room(back - 81)}
}

// A 3.2 mm folded return at each rib-knit edge. Continue the same wales
// around the turn and underneath the wrist, following the tapered cuff.
function ribEdge(b: NightBuilder, band: GridPanel, end: boolean) {
  const row = (end ? band.at(-1) : band[0])!,
    neighbor = (end ? band.at(-2) : band[1])!
  const profile = [
    [1.5, -0.45, 0.27],
    [0.7, 0.01, 0.03],
    [0, 0.08, 0],
    [-0.67, -0.09, 0],
    [-1.17, -0.53, 0.05],
    [-1.45, -1.26, 0.13],
    [-1.38, -2.08, 0.22],
    [-0.81, -2.87, 0.32],
    [0, -3.26, 0.47],
    [1.6, -3.36, 0.62],
    [3.2, -3.27, 0.7],
  ]
  const line = grid(
    b,
    'ribbing',
    row.length - 1,
    profile.length - 1,
    (u: number, v: number, i: number, j: number) => {
      const {p, normal} = row[i],
        [offset, depth] = profile[j]
      const tangent = neighbor[i].p.clone().sub(p).normalize()
      return p
        .clone()
        .addScaledVector(tangent, offset * 0.001)
        .addScaledVector(normal, depth * 0.001)
    },
    end ? band.flip : !band.flip,
  )
  for (const [j, course] of line.entries())
    for (const [i, t] of course.entries()) {
      b.uv[2 * t.id] = b.uv[2 * row[i].id]
      b.uv[2 * t.id + 1] = b.uv[2 * row[i].id + 1] + (end ? 1 : -1) * (t.v - 0.0015)
      b.occlusion[t.id] = profile[j][2]
    }
}

// A shallow double-needle seam. The two thread ridges sit on either side
// of the join with the outer faces gathered into a narrow pinched bed.
function flatlock(b: NightBuilder, line: GridCell[], side: number) {
  const profile = [
    [-3.1, -0.33, 0.42],
    [-2.8, 0.42, 0.35],
    [-2.3, 0.81, 0.09],
    [-1.94, 1.1, 0.02],
    [-1.56, 0.69, 0.32],
    [-0.92, 0.93, 0.08],
    [-0.52, 0.87, 0.14],
    [0, 0.36, 0.62],
    [0.55, 0.85, 0.16],
    [0.95, 0.95, 0.08],
    [1.56, 0.67, 0.35],
    [1.94, 1.09, 0.02],
    [2.3, 0.84, 0.07],
    [2.8, 0.43, 0.29],
    [3.1, -0.33, 0.39],
  ]
  seamStrip(
    b,
    'stitching',
    line,
    side,
    profile.map(([x, h, a]) => [x * 1.18, h * 1.63, a]),
  )
}

function seamStrip(b: NightBuilder, region: string, line: GridCell[], side: number, profile: number[][]) {
  const right = line.map(({normal, p}, i) => {
    const d = (line[i + 1]?.p ?? p).clone().sub(line[i - 1]?.p ?? p)
    return normal.clone().cross(d).normalize().multiplyScalar(side)
  })
  const rows = grid(
    b,
    region,
    line.length - 1,
    profile.length - 1,
    (u: number, v: number, i: number, j: number) => {
      const [x, z] = profile[j],
        {p, normal} = line[i]
      return p
        .clone()
        .addScaledVector(right[i], x * 0.001)
        .addScaledVector(normal, z * 0.001)
    },
    side < 0,
  )
  for (const [j, row] of rows.entries())
    for (const t of row) {
      b.occlusion[t.id] = profile[j][2]
      // Reverse the V axis to distinguish this strip from flat seam tape.
      b.uv[2 * t.id + 1] = -t.v
    }
}

// Sew the pocket top and bottom into the front panel. Return only the
// short lower sections of the side seams, leaving both hand slots open.
function tack(b: NightBuilder, line: GridCell[], backing: (i: number) => Vector3, reverse: boolean) {
  const rows = grid(
    b,
    'pocket',
    line.length - 1,
    4,
    (_: number, v: number, i: number) => {
      const {p, normal} = line[i]
      const under = backing(i).addScaledVector(normal, -0.00036)
      return under.lerp(p, smooth(v))
    },
    reverse,
  )
  for (const [j, row] of rows.entries()) for (const t of row) b.occlusion[t.id] = 0.83 - (0.44 * j) / 4
}

// Bilinear access to the settled panel keeps the patch and cord on the
// outside of the cloth, including on body shapes with more projection.
function sample(rows: GridPanel, x: number, y: number) {
  const i = min(rows[0].length - 2, Math.floor(x)),
    j = min(rows.length - 2, Math.floor(y))
  const along = (row: GridCell[], k: 'p' | 'normal') => row[i][k].clone().lerp(row[i + 1][k], x - i)
  const between = (k: 'p' | 'normal') => along(rows[j], k).lerp(along(rows[j + 1], k), y - j)
  return {p: between('p'), normal: between('normal').normalize()}
}

function pouch(b: NightBuilder, front: GridPanel, sign: number, mm: number, scale: number) {
  const span = min(1.18, max(0.7, scale * 0.01))
  // Narrow top edge, deep curved hand openings, straight sides.
  const target = sample(front, 0, 31 * span).p.y
  const handOpening = (v: number) => max(0, min(1, (v - 0.31) / 0.69))
  const side = (v: number) => {
    const hand = handOpening(v)
    return span * (24.7 - 8.22 * hand - 1.17 * sin(hand * PI) - 0.52 * bell(v / 0.18) - 0.32 * bell((v - 0.31) / 0.09))
  }
  const facing = (u: number, v: number) => {
    const surface = sample(front, u * side(v), v * 30.8 * span)
    surface.p.y += smooth((v - 0.94) / 0.06) * (target - surface.p.y) * 0.76
    return surface
  }
  const rows = grid(
    b,
    'pocket',
    30,
    34,
    (u: number, v: number) => {
      const {p, normal} = facing(u, v),
        hand = handOpening(v)
      const loft =
        4.35 +
        8.3 * sin(PI * v) * cos(PI * u * 0.5) +
        17 * sin(hand * PI) * bell((u - 0.97) / 0.25) +
        8.9 * crease((v - 0.28 - 0.08 * cos(PI * u) - sign * u * 0.09) / 0.12) * sin(u * PI) +
        3.1 * bell((v - 0.084) / 0.084) * cos((15 + sign * 2) * u + 4 * v) +
        3.5 * crease((u - 0.6 - sign * 0.05 + 0.16 * v) / 0.11) * bell((v - 0.65) / 0.3)
      const welt = 0.6 * bell((u - 0.957) / 0.032) + 0.55 * bell((v - 0.966) / 0.032)
      // Ease across the pocket face while keeping its cut line taut.
      // The free opening bows forward instead of sliding toward the hip.
      p.y += 1.17 * mm * cos(11 * u + sign * u) * bell(v / 0.21)
      p.z += 0.74 * mm * (loft + welt) - mm * bell((v - 0.79) / 0.22) * bell((u - 0.97) / 0.27) * 10.1 * sin(PI * hand)
      return p.addScaledVector(normal, 0.26 * mm * (loft + welt))
    },
    sign < 0,
  )
  // Estimate normals with the settled tangent on each edge.
  for (const [j, row] of rows.entries())
    for (const [i, t] of row.entries()) {
      const right = (row[i + 1] ?? t).p.clone().sub((row[i - 1] ?? t).p)
      const up = (rows[j + 1]?.[i] ?? t).p.clone().sub((rows[j - 1]?.[i] ?? t).p)
      t.normal = right.cross(up).normalize().multiplyScalar(sign)
      b.uv[2 * t.id] *= sign
      b.occlusion[t.id] = min(
        0.94,
        0.65 * bell((i - 28) / 0.65) +
          0.56 * bell((j - 32) / 0.78) +
          0.41 * bell(j / 7) +
          0.59 * bell((j - 11 - sign * 3) / 3) * bell((i - 20) / 8) +
          0.41 * bell((j - 19 + 3 * sign) / 11) * bell((i - 12 - sign * 3) / 3),
      )
    }
  // The fill between the pouch and front closes at the two tacks.
  // Darken the facing underneath the hand openings, leaving the edge
  // itself clear to catch the studio light.
  for (const [j, row] of front.entries())
    for (const [i, t] of row.entries()) {
      const v = j / (30.8 * span),
        w = side(v)
      const edge = bell((i - w + 0.39) / 2.13) * (1 - smooth((v - 0.99) / 0.05))
      const crown = bell((v - 1) / 0.039) * (1 - smooth((i - w) / 1.7))
      // Behind each opening the second ply shields the chest from nearly
      // the entire hemisphere. Reserve the last .07 for this cavity.
      const slot = smooth((v - 0.31) / 0.11) * (1 - smooth((v - 0.87) / 0.13))
      const inside = slot * smooth((w + 1.4 - i) / 2.1)
      const seam = min(0.93, b.occlusion[t.id] + 1.2 * edge + 0.75 * crown)
      b.occlusion[t.id] = mix(seam, 1, inside)
    }
  tack(b, rows[0], i => facing(i / 30, 0).p, sign < 0)
  tack(b, rows.at(-1)!, i => facing(i / 30, 1).p, sign > 0)
  tack(
    b,
    rows.slice(0, 12).map(row => row.at(-1)!),
    j => facing(1, j / 34).p,
    sign < 0,
  )
  // Fold the hand openings back along their bias. The raised outer
  // turn and the second line of topstitch bound a nine millimetre lip.
  const fold = [
    [6, -3.1, 0.97],
    [2, -3.4, 0.96],
    [0, -3.2, 0.92],
    [-1.9, -2.1, 0.76],
    [-2.25, -0.9, 0.9],
    [-2.15, 0.2, 0.75],
    [-1.6, 1.62, 0.37],
    [-0.75, 2.26, 0.14],
    [0.55, 3.36, 0.01],
    [1.35, 1.38, 0.58],
    [2.15, 2.94, 0.03],
    [3.9, 2.73, 0.06],
    [6.3, 2.43, 0.11],
    [7.4, 0.97, 0.72],
    [8.1, 1.9, 0.18],
    [8.64, -0.46, 0.62],
  ]
  seamStrip(
    b,
    'pocket',
    rows.map(row => row.at(-1)!),
    sign,
    fold,
  )
  seamStrip(
    b,
    'pocket',
    rows.at(-1)!,
    -sign,
    fold.map(([x, h, a]) => [x * 0.64, h * 0.98, a]),
  )
  tape(
    b,
    'stitching',
    rows.map(row => row.at(-3)!),
    1.2,
    -sign,
    false,
    2.03,
  )
  tape(b, 'stitching', rows.at(-2)!, 1.08, -sign, false, 1.65)
  flatlock(b, rows[0], sign)
}

function tube(
  b: NightBuilder,
  region: string,
  curve: CatmullRomCurve3,
  radius: number | ((v: number) => number),
  count: number,
  segments = 10,
) {
  const frames = curve.computeFrenetFrames(count, false)
  grid(b, region, segments, count, (u: number, v: number, i: number, j: number) => {
    const d = typeof radius === 'function' ? radius(v) : radius
    return curve
      .getPointAt(v)
      .addScaledVector(frames.normals[j], d * cos(tau * u))
      .addScaledVector(frames.binormals[j], d * sin(tau * u))
  })
}

// The lining runs from the neckline down to the low point at the back.
// It doubles over there, then folds into the gathered drawstring channel.
function hoodHalf(
  b: NightBuilder,
  [front, back]: GridPanel[],
  sign: number,
  mm: number,
  height: number,
  length: number,
) {
  const point = (x: number, y: number, z: number) => new Vector3(sign * x * mm, b.waist + y * mm, z * mm)
  const neckEdge = [...front[top].slice(0, neck + 1), ...back[top].slice(0, neck).reverse()]
  const lift = (height - 50) * 0.42
  const path = (points: [number, number, number][]) => new CatmullRomCurve3(points.map(args => point(...args)))
  const rim = path([
    [-12, 296, 112],
    [23, 319, 108],
    [54, 341, 74],
    [68, 361, 10],
    [86, 358, -53],
    [106, 338, -93],
    [87, 333, -125],
    [51, 323, -149],
    [0, 316, -153],
  ])
  const lip = path([
    [-7, 289, 109],
    [32, 301, 103],
    [78, 337, 68],
    [99, 354, 3],
    [119, 332, -68],
    [122, 308, -107],
    [99, 290, -129],
    [54, 283, -144],
    [0, 279, -151],
  ])
  const outer = path([
    [0, 286, 109],
    [39, 299, 98],
    [79, 332, 58],
    [110, 340, -5],
    [128, 322, -71],
    [132, 285, -98],
    [117, 245, -105],
    [76, 221, -116],
    [0, 204, -111],
  ])
  const inner = path([
    [0, 286, 104],
    [32, 297, 92],
    [65, 322, 48],
    [78, 342, -6],
    [92, 318, -58],
    [109, 287, -83],
    [97, 247, -92],
    [61, 216, -96],
    [0, 202, -98],
  ])
  const rows = grid(
    b,
    'hood',
    neck * 2,
    52,
    (u: number, v: number, i: number) => {
      const start = neckEdge[i].p
      const shape = new CatmullRomCurve3([
        start,
        inner.getPoint(u),
        outer.getPoint(u),
        lip.getPoint(u),
        rim.getPoint(u),
      ])
      const p = shape.getPoint(v)
      const rear = smooth((u - 0.38) / 0.41)
      const cheek = sin(PI * u) * bell((u - 0.62) / 0.23)
      const tilt = sin(PI * u) * sign
      const ridge = crease((v - 0.65 + 0.095 * sin(7 * u) + 0.023 * tilt) / 0.079)
      const creaseBack = crease((v - 0.83 + 0.038 * cos(11 * u)) / 0.067)
      const rolled = 7.4 * ridge + 4.7 * creaseBack
      p.x += mm * sign * cheek * (rolled + 5 * sin(14 * v + tilt) * sin(PI * v))
      p.z += mm * (5 * sign * bell(u / 0.118) * smooth(v) - rear * (rolled + 6 * bell((v - 0.97) / 0.05)))
      p.y += mm * v * (lift * (0.56 + 0.44 * rear) + rear * 4 * sin(13 * v) + tilt * 5)
      return p
    },
    sign > 0,
  )
  for (const [j, row] of rows.entries())
    for (const [i, t] of row.entries()) {
      const along = (row[i + 1] ?? t).p.clone().sub((row[i - 1] ?? t).p)
      const up = (rows[j + 1]?.[i] ?? t).p.clone().sub((rows[j - 1]?.[i] ?? t).p)
      t.normal = along.cross(up).normalize().multiplyScalar(sign)
      b.uv[t.id * 2] *= sign
      b.occlusion[t.id] =
        0.47 * bell(j / 16) + 0.28 * bell((j - 42) / 2) + 0.33 * bell((j - 36) / 3) * bell((i - 26) / 10)
    }
  const opening = rows.at(-1)!
  const rolledEdge = new CatmullRomCurve3(opening.map(t => t.p))
  tube(b, 'hood', rolledEdge, 3.7 * mm, 59)
  tape(b, 'stitching', rows.at(-5)!, 1.7, sign, false, 0.6)
  if (sign === 1) tube(b, 'stitching', new CatmullRomCurve3(rows.map(row => row.at(-1)!.p)), 1.6 * mm, 55)
  // Centre the eyelet on the rolled channel. The overlap is attached to
  // the collar on either side, crossing just under the two eyelets.
  const start = opening[6].p.clone().addScaledVector(new Vector3(0, -5, 5.5), mm)
  grid(b, 'hardware', 24, 10, (u: number, v: number) => {
    const r = 4.65 + 1.01 * cos(tau * v)
    return start.clone().addScaledVector(new Vector3(cos(tau * u) * r, sin(tau * u) * r, sin(tau * v) * 1.04), mm)
  })
  // Intersect a vertical drawstring with the front at the actual trial
  // height. Use the same clearance test for the end of the rigid ferrule.
  function faceDepth(x: number, y: number) {
    const at = (row: GridCell[]) => {
      let i = 1
      while (i < neck && sign * (row[i].p.x - x) < 0) i++
      const a = row[i - 1].p,
        c = row[i].p
      return a.clone().lerp(c, max(0, min(1, (x - a.x) / (c.x - a.x || 1))))
    }
    let lo = 0,
      hi = top
    while (hi - lo > 1) {
      const j = (lo + hi) >> 1
      if (at(front[j]).y > y) hi = j
      else lo = j
    }
    const a = at(front[lo]),
      c = at(front[hi])
    return mix(a.z, c.z, max(0, min(1, (y - a.y) / (c.y - a.y || 1))))
  }
  const tail = max(0.4, min(1.54, length * 0.01))
  const points = [
    start.clone().addScaledVector(new Vector3(0, 0.8, -2), mm),
    start,
    start.clone().addScaledVector(new Vector3(sign * 0.4, -3, 6), mm),
  ]
  for (let i = 1; i <= 24; i++) {
    const v = i / 24
    const y = start.y - mm * (4 + 146 * v * tail)
    const x = start.x + mm * sign * (1.9 * sin(v * PI) - 3 * v)
    const z = faceDepth(x, y) + 4.46 * mm
    points.push(new Vector3(x, y, max(start.z + mm * (6 + 5 * smooth(v / 0.28)), z)))
  }
  for (let k = 0; k < 2; k++)
    for (let i = 3; i < points.length - 1; i++) {
      const z = (points[i - 1].z + points[i + 1].z) * 0.5
      points[i].z = max(points[i].z, z)
    }
  const cordPath = new CatmullRomCurve3(points)
  tube(b, 'cord', cordPath, v => mm * (3.11 - 0.85 * smooth((v - 0.954) / 0.046)), 64, 12)
  for (const row of front.slice(46))
    for (const t of row.slice(2, 12)) {
      const d = min(...points.map(p => p.distanceTo(t.p))) / mm
      b.occlusion[t.id] = min(0.9, b.occlusion[t.id] + 0.59 * bell(d / 6.2))
    }
  const tip = points.at(-1)!
  const end = tip.clone().addScaledVector(new Vector3(sign * 0.5, -16.8, 0.12), mm)
  end.z = max(end.z, faceDepth(end.x, end.y) + 3.45 * mm)
  tube(
    b,
    'hardware',
    new CatmullRomCurve3([tip, end]),
    v => mm * (1.92 + 0.23 * bell(v / 0.12) + 0.09 * bell((v - 0.83) / 0.16) - 1.91 * smooth((v - 0.9) / 0.1)),
    12,
    16,
  )
}

// When both thighs close against the abdomen the front welt rides up over
// the waistband. Ease the doubled edge out toward the lap and blend through
// the pouch so the trim follows the same curve as the cloth beneath it.
export function pose(
  cut: NightCut,
  ref: NightFrame,
  frame: NightFrame,
  body: NightBody,
  positions: Float32Array,
): void {
  const joint = (name: string, model = frame) =>
    new Vector3().fromArray(model.joints, 3 * body.jointNames.indexOf(name))
  lowerUnderarm(joint, positions)
  const hip = joint('pelvis'),
    left = joint('thigh_l'),
    right = joint('thigh_r')
  const across = left.clone().sub(right),
    scale = across.length() / 0.173
  const up = joint('spine_01').sub(hip).normalize()
  const front = new Vector3().crossVectors(across.normalize(), up).normalize()
  const reach = (side: string, thigh: Vector3) =>
    joint('calf_' + side)
      .sub(thigh)
      .normalize()
      .dot(front)
  const sit = smooth((min(reach('l', left), reach('r', right)) - 0.9) / 0.06)
  if (!sit) return
  const rest = joint('pelvis', ref),
    p = cut.positions
  const lift = up.multiplyScalar(0.024).addScaledVector(front, 0.019)
  const v = new Vector3()
  for (let i = 0; i < positions.length; i += 3) {
    const h = (p[i + 1] - rest.y) / scale,
      z = (p[i + 2] - rest.z) / scale
    if (h > 0.156 || z < 0.024) continue
    const weight = sit * scale * smooth((0.156 - h) / 0.085) * smooth((z - 0.024) / 0.064)
    const x = (p[i] - rest.x) / scale
    v.fromArray(positions, i)
      .addScaledVector(lift, weight)
      .addScaledVector(across, 0.075 * x * weight)
      .toArray(positions, i)
  }
}

// When both arms hang straight down there is very little space between
// the inner upper arm and the ribcage. Feed the underarm folds lower into
// the open part of that channel before projecting onto the two surfaces.
function lowerUnderarm(joint: (name: string) => Vector3, p: Float32Array) {
  const left = joint('upperarm_l'),
    right = joint('upperarm_r')
  const up = joint('neck_01').sub(joint('spine_03')).normalize()
  const drop = (side: string, shoulder: Vector3) =>
    -joint('lowerarm_' + side)
      .sub(shoulder)
      .normalize()
      .dot(up)
  const lowered = smooth((min(drop('l', left), drop('r', right)) - 0.91) / 0.043)
  if (!lowered) return
  const across = left.clone().sub(right),
    scale = across.length() / 0.33
  const front = new Vector3().crossVectors(across.normalize(), up).normalize()
  const center = left.lerp(right, 0.5),
    v = new Vector3()
  for (let i = 0; i < p.length; i += 3) {
    v.fromArray(p, i).sub(center)
    const x = abs(v.dot(across)) / scale
    if (x < 0.093 || x > 0.167) continue
    const y = v.dot(up) / scale,
      z = v.dot(front) / scale
    const mask =
      smooth((0.037 - abs(x - 0.13)) / 0.022) *
      smooth((0.066 - abs(y + 0.077)) / 0.045) *
      smooth((0.051 - abs(z + 0.016)) / 0.03)
    if (mask)
      v.fromArray(p, i)
        .addScaledVector(up, -0.019 * mask * lowered * scale)
        .toArray(p, i)
  }
}
