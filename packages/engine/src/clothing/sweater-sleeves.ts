import type {WardrobeBody} from '../types/conform.ts'
import type {CutFrame, CutRegions, PanelBuilder} from '../types/garments.ts'
import type {GarmentItem} from '../types/state.ts'
import {clamp, smooth} from '../math/mesh.ts'

const tau = Math.PI * 2
const mix = (a: number, b: number, t: number) => a + (b - a) * t
const bell = (x: number) => Math.exp(-x * x)

// Measure in the fitting pose. The open ribbed cuff needs to clear the ulna
// and the base of the thumb even when the sleeve is shortened or extended.
function armMeasures(
  points: ArrayLike<number>,
  sign: number,
  start: number,
  end: number,
  elbow: {y: number; z: number},
  wrist: {y: number; z: number},
  mm: number,
) {
  const n = 30,
    step = (end - start) / n
  const rows = Array.from({length: n + 1}, (): number[][] => [])
  for (let i = 0; i < points.length; i += 3) {
    const x = sign * points[i],
      y = points[i + 1],
      z = points[i + 2]
    const j = Math.round((x - start) / step)
    if (j < 0 || j > n || Math.abs(y - elbow.y) > 82 * mm || Math.abs(z - elbow.z) > 82 * mm) continue
    for (let k = Math.max(j - 1, 0); k <= Math.min(j + 1, n); k++) rows[k].push([y, z])
  }
  const sections = rows.map((row, i) => {
    if (!row.length)
      return [mix(elbow.y, wrist.y, i / n), mix(elbow.z, wrist.z, i / n), 40 * mm, 40 * mm, 40 * mm, 40 * mm]
    const [y, z] = [0, 1].map(k => {
      const values = row.map(p => p[k])
      return (Math.min(...values) + Math.max(...values)) * 0.5
    })
    const ry = Math.max(15 * mm, ...row.map(p => Math.abs(p[0] - y)))
    const rz = Math.max(15 * mm, ...row.map(p => Math.abs(p[1] - z)))
    const expand = Math.max(...row.map(p => Math.hypot((p[0] - y) / ry, (p[1] - z) / rz)))
    return [y, z, ry * expand, rz * expand, ry, rz]
  })
  return (x: number) => {
    const t = clamp((x - start) / step, 0, n),
      i = Math.min(n - 1, Math.floor(t))
    return sections[i].map((v, k) => mix(v, sections[i + 1][k], t - i))
  }
}

// Round the top of each wale. Two short depressions flank the wider cable.
// In the UVs each cable occupies 64 mm and the cuff rib occupies 16 mm.
function cable(u: number) {
  const d = Math.abs(u - Math.round(u))
  return 1.9 * bell(d / 0.19) - 1.4 * bell((d - 0.27) / 0.043) + 0.55 * Math.cos(tau * 4 * u)
}

function sleeve(
  b: PanelBuilder,
  body: Pick<WardrobeBody, 'jointNames'>,
  frame: Pick<CutFrame, 'positions' | 'joints'>,
  item: Pick<GarmentItem, 'regions'>,
  sign: number,
) {
  const joint = (name: string) => {
    const i = body.jointNames.indexOf(name + (sign > 0 ? '_l' : '_r')) * 3
    return {x: sign * frame.joints[i], y: frame.joints[i + 1], z: frame.joints[i + 2]}
  }
  const root = joint('upperarm'),
    elbow = joint('lowerarm'),
    wrist = joint('hand')
  const {sleeves, cuffs} = item.regions as CutRegions
  const mm = (wrist.x - root.x) / 435
  if (!(mm > 0)) return
  const ease = clamp(sleeves.fit.ease * 0.32, -9, 28)
  const end = root.x + (wrist.x - root.x) * clamp(0.01 * sleeves.fit.length, 0.42, 1.12)
  const width = 46 * mm * clamp(cuffs.fit.length * 0.01, 0.4, 1.8)
  const join = end - width
  const measure = armMeasures(frame.positions, sign, root.x + 40 * mm, end, elbow, wrist, mm)
  const base = measure(join),
    tip = measure(end)
  // The rib binding stretches locally over the hand. A single large
  // circumscribed ring leaves a rigid air gap over the narrower wrist.
  const cuffRadius = (section: number[], k: number) =>
    Math.max(section[k + 4] + mm * (8 + ease * 0.18), section[k + 2] + 4 * mm)
  const cuffSize = [0, 1].map(k => cuffRadius(base, k))
  const phase = sign * 0.59
  const point = (x: number, y: number, z: number) => [sign * x, y, z]
  function strip<D>(
    region: string,
    rows: D[],
    cols: number,
    repeat: number,
    sample: (data: D, u: number, c: number, s: number, a: number) => [p: number[], v: number],
  ) {
    let prior: number[] | undefined
    for (const data of rows) {
      const row: number[] = []
      for (let j = 0; j <= cols; j++) {
        const u = j / cols,
          a = (u - 0.5) * tau
        const [p, v] = sample(data, u, Math.cos(a), Math.sin(a), a)
        row.push(b.vertex(region, p, repeat * u, v))
        if (j && prior) {
          if (sign > 0) b.quad(prior[j - 1], prior[j], row[j], row[j - 1])
          else b.quad(prior[j - 1], row[j - 1], row[j], prior[j])
        }
      }
      prior = row
    }
  }

  // The bodice places one upper seam further down the arm, under the low
  // edge of the collar. Both seams share the bodice's 40 angular divisions.
  const seam = Array.from({length: 81}, (_, j) => {
    const a = (j / 80 - 0.5) * tau
    return b.armhole!(sign, 0.5 + 0.5 * Math.cos(a), a < 0)
  })
  const shoulder = sign * seam[40][0]
  const span = join - shoulder
  const roll = Math.min(0.35 * span, 42 * mm)
  const rows = Array.from({length: 51}, (_, i) => i / 50)
  const rib = (u: number) => mm * (1.15 * Math.cos(14 * tau * u) - 0.31 * Math.cos(28 * tau * u))
  const cuff = (t: number, r: number, u: number, c: number, s: number) => {
    const d = mm * r + rib(u)
    const radius = (k: number) => mix(cuffSize[k], cuffRadius(tip, k), t) + d
    return point(join + width * t, mix(base[0], tip[0], t) + c * radius(0), mix(base[1], tip[1], t) + s * radius(1))
  }
  // The last rows roll inward at the cuff. Extra length on the underside
  // gives a soft overhang, gathered into the much smaller wrist opening.
  // Axial advance, fullness, remaining knitted length in millimetres.
  const turn = [
    [0.18, 0.99, 65],
    [0.36, 0.965, 57],
    [0.53, 0.91, 49],
    [0.68, 0.85, 42],
    [0.81, 0.76, 35],
    [0.92, 0.65, 29],
    [1.02, 0.53, 23],
    [1.09, 0.39, 17],
    [1.11, 0.26, 12],
    [1.1, 0.14, 7],
    [1.07, 0.06, 3],
    [1, 0, 0],
  ]
  strip('sleeves', [...rows, ...turn], 80, 0.384, (data, u, c, s, a) => {
    const [dx, full, hem] = Array.isArray(data) ? data : [0, 1, 73]
    if (!full) return [cuff(0, 0, u, c, s), 0]
    const t = Array.isArray(data) ? 1 : data
    const edge = seam[Math.round(u * 80)]
    const arc = Math.sin(t * Math.PI)
    const release = smooth(0, 0.22, t)
    const x = mix(sign * edge[0], shoulder, release) * (1 - t) + (join - roll) * t + roll * dx
    const [cy, cz, ry, rz] = measure(x)
    const wave = 6 * a + phase + 0.48 * Math.sin(3 * a + 1.8 * t)
    const pleat = 9 * a + Math.sin(4 * a + phase) + 1.8 * t + 0.42 * dx
    const balloon = bell((t - 0.99) / 0.18)
    const gather = Math.sin(Math.PI * full)
    const elbowFold = bell(((x - elbow.x) / mm - 14 * c + 13 * s) / 32)
    const folds =
      2 * Math.sin(wave + t) * arc +
      ((5.3 + 5 * gather) * Math.cos(pleat) - 2.2 * Math.cos(2 * pleat)) * balloon +
      elbowFold * (2.6 * Math.sin(6 * a + phase) - 1.8 * s)
    // Start close to the shoulder and release the balloon volume down
    // the sleeve. The folded cuff and its overhang keep their full width.
    const loft = 45 + 9 * smooth(0.1, 0.5, t) + ease + 3 * t + 10 * balloon + folds + cable(6 * u)
    const gathered = full * (0.8 * balloon + 0.2 * t)
    const forward = mm * (gathered * (5 * Math.sin(wave) - 7 * c) + gather * 3 * Math.cos(pleat))
    const y = mix(base[0], cy, full) - mm * full * (6 * arc + 7 * balloon + 6 * (1 - smooth(0.11, 0.44, t)))
    // Gather spare length on the underside of the sleeve. Leave the
    // crown free to settle onto the wrist instead of preforming a dome.
    const under = (1 - c) * 0.5
    const radial = (k: number, r: number) =>
      mix(cuffSize[k] + rib(u), Math.max(r + 6 * mm, (loft + (under - 0.5) * 28 * balloon) * mm), full)
    const twist = 0.04 * balloon * full * Math.sin(5 * a + phase) + 0.05 * gather * Math.sin(pleat)
    const target = point(
      x + forward,
      y + Math.cos(a + twist) * radial(0, ry),
      mix(base[1], cz, full) + Math.sin(a + twist) * radial(1, rz),
    )
    // Blend over the deltoid instead of projecting the circular loft onto
    // the exposed shoulder. This retains the asymmetric neckline.
    const out = [target[0], mix(edge[1], target[1], release), mix(edge[2], target[2], release)]
    return [out, (1 - t) * (span - roll) + hem * mm]
  })

  // A rounded folded edge and inward return at the wrist give the rib
  // binding real thickness. The contrast stripe is placed by the wool shader.
  const ringRows = [
    [0, 0],
    [0.12, 0.5],
    [0.3, 0],
    [0.5, -0.5],
    [0.75, 0],
    [0.9, 0.5],
    [0.96, 0.55],
    [1, 0],
    [1.03, -1.5],
    [1.035, -3.5],
    [1.01, -5],
    [0.97, -5.5],
    [0.85, -5.5],
    [0.1, -5],
    [-0.06, -2],
    [0, 0],
  ]
  strip('cuffs', ringRows, 80, 0.224, ([t, r], u, c, s) => [cuff(t, r, u, c, s), (1 - t) * 0.046])
}

export function sweaterSleeves(
  builder: PanelBuilder,
  body: Pick<WardrobeBody, 'jointNames'>,
  frame: Pick<CutFrame, 'positions' | 'joints'>,
  item: Pick<GarmentItem, 'regions'>,
): void {
  for (const sign of [-1, 1]) sleeve(builder, body, frame, item, sign)
}
