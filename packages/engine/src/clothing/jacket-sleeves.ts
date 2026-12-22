import type {WardrobeBody} from '../types/conform.ts'
import type {CutFrame, CutRegions, PanelBuilder} from '../types/garments.ts'
import type {GarmentItem} from '../types/state.ts'
import {Vector3} from 'three'
import {clamp, smooth} from '../math/mesh.ts'

const tau = Math.PI * 2
const mix = (a: number, b: number, v: number) => a + (b - a) * v
const bell = (x: number) => Math.exp(-x * x)
const point = (xyz: number[]) => new Vector3().fromArray(xyz)

// Cut the sleeve in the fitting T pose. Use measured arm cross sections so
// the pitch of the elbow, wrist width and shoulder height follow the wearer.
function armSections(p: ArrayLike<number>, sign: number, root: Vector3, wrist: Vector3, end: number, scale: number) {
  const first = Math.abs(root.x),
    last = Math.max(end, Math.abs(wrist.x)),
    n = 26,
    step = (last - first) / n
  const rows = Array.from({length: n + 1}, (): number[][] => [])
  for (let i = 0; i < p.length; i += 3) {
    const x = sign * p[i],
      y = p[i + 1],
      z = p[i + 2]
    if (x < first + 0.011 * scale || x > last + step) continue
    const t = (x - first) / (last - first)
    if (Math.abs(y - mix(root.y, wrist.y, t)) > 0.079 * scale || Math.abs(z - mix(root.z, wrist.z, t)) > 0.073 * scale)
      continue
    const j = Math.round(t * n)
    for (let k = Math.max(j - 1, 0); k <= Math.min(j + 1, n); k++) rows[k].push([y, z])
  }
  const sections = rows.map((row, i) => {
    const fraction = i / n
    if (!row.length)
      return [mix(root.y, wrist.y, fraction), mix(root.z, wrist.z, fraction), 0.042 * scale, 0.038 * scale]
    const [y, z] = [0, 1].map(j => {
      const values = row.map(v => v[j])
      return (Math.min(...values) + Math.max(...values)) * 0.5
    })
    const ry = Math.max(...row.map(v => Math.abs(v[0] - y)), 0.015 * scale)
    const rz = Math.max(...row.map(v => Math.abs(v[1] - z)), 0.015 * scale)
    const envelope = Math.max(...row.map(v => Math.hypot((v[0] - y) / ry, (v[1] - z) / rz)))
    return [y, z, ry * envelope, rz * envelope]
  })
  // Smooth the measuring stations, keeping fuller areas at the elbow.
  const fit = sections.map((row, i) =>
    row.map((v, j) => 0.5 * v + 0.25 * sections[Math.max(i - 1, 0)][j] + 0.25 * sections[Math.min(i + 1, n)][j]),
  )
  return (x: number) => {
    const r = clamp((x - first) / step, 0, n),
      i = Math.min(n - 1, Math.floor(r))
    return fit[i].map((v, j) => mix(v, fit[i + 1][j], r - i))
  }
}

// One narrow tuck with a raised lip and a tighter shadow line.
function tuck(d: number, width: number) {
  return bell(d / width) - 0.52 * bell((d + width * 1.23) / (width * 0.63))
}

function sleeve(
  b: PanelBuilder,
  body: Pick<WardrobeBody, 'jointNames'>,
  frame: CutFrame,
  item: Pick<GarmentItem, 'regions'>,
  sign: number,
) {
  const side = sign > 0 ? '_l' : '_r'
  const joint = (name: string) => new Vector3().fromArray(frame.joints, 3 * body.jointNames.indexOf(name + side))
  const root = joint('upperarm'),
    elbow = joint('lowerarm'),
    wrist = joint('hand')
  const start = Math.abs(root.x),
    length = Math.abs(wrist.x) - start
  const scale = length / 0.435
  if (!(scale > 0)) return
  const {sleeves, cuffs} = item.regions as CutRegions
  const ease = clamp((sleeves.fit.ease ?? 0) * 0.00028, -0.005, 0.03) * scale
  const end = start + length * clamp(sleeves.fit.length * 0.01, 0.32, 1.12) + 0.002 * scale
  const width = Math.min(0.32 * (end - start), 0.062 * scale * clamp(cuffs.fit.length * 0.01, 0.4, 1.8))
  const join = end - width,
    stop = join + 0.013 * scale
  const measure = armSections(frame.positions, sign, root, wrist, end, scale)
  const phase = sign * 0.29
  const stations = 56
  // U runs around the arm, with its closure hidden underneath. V follows
  // the grain from the gathered shoulder to the cuff.
  function grid(
    region: string,
    rows: number[],
    cols: number,
    position: (v: number, a: number, u: number, k: number) => Vector3,
    uSize: number,
    reverse = false,
  ) {
    let last: number[] | undefined
    for (const [k, v] of rows.entries()) {
      const row: number[] = []
      for (let j = 0; j <= cols; j++) {
        const u = j / cols,
          a = (u - 0.5) * tau
        row.push(b.vertex(region, position(v, a, u, k), u * uSize, v))
        if (j && last) {
          if (sign > 0 !== reverse) b.quad(last[j - 1], last[j], row[j], row[j - 1])
          else b.quad(last[j - 1], row[j - 1], row[j], last[j])
        }
      }
      last = row
    }
  }
  const hole = (a: number) => point(b.armhole!(sign, (1 + Math.cos(a)) * 0.5, Math.sin(a) < 0))
  const arm = (x: number, a: number, extra = 0) => {
    const c = Math.cos(a),
      s = Math.sin(a)
    const [y, z, ry, rz] = measure(x)
    const l = (x - start) / scale,
      e = (x - Math.abs(elbow.x)) / scale
    // A pair of diagonal folds converges on the inside of the elbow.
    const front = smooth(-0.48, 0.9, s)
    const bend =
      tuck(e + 0.021 - 0.014 * c - 0.006 * s, 0.011) * 0.008 +
      tuck(e - 0.014 + 0.012 * c - 0.004 * s, 0.009) * 0.007 +
      tuck(e + 0.059 - 0.032 * c, 0.018) * 0.005
    const drape =
      0.005 * tuck(l - 0.126 + 0.046 * c + 0.02 * s, 0.019) +
      0.004 * tuck(l - 0.082 + 0.031 * c, 0.021) * s +
      0.0043 * tuck((x - join) / scale + 0.041 + 0.021 * c + 0.006 * s, 0.013) * front
    const taper = smooth(join - 0.046 * scale, join + 0.01 * scale, x)
    const folds = (bend * (0.23 + 0.77 * front) + drape) * (1 - taper)
    const slack = (0.007 + 0.003 * bell((l - 0.138) / 0.077) - 0.0005 * taper + folds) * scale + ease
    const mid = new Vector3(sign * x, y + (ry + slack) * c, z + (rz + slack) * s)
    // Keep the underside loose while removing the excess above the deltoid
    // introduced by the circumscribed arm sections.
    mid.y -= scale * 0.009 * smooth(-0.3, 0.86, c) * (1 - smooth(0.115, 0.19, l))
    if (l < 0.11) {
      // Run three small pleats out of the seam and release the fullness
      // gradually over the deltoid. Pin the actual cut edge to the bodice.
      const seam = hole(a)
      const gather = bell((l - 0.022) / 0.033) * smooth(-0.38, 0.58, c) * smooth(0.007, 0.014, l)
      const wave = 11 * a + 0.4 * Math.sin(6 * a + phase) + l * 22
      const puff = (0.0039 * Math.cos(wave) + 0.0014 * Math.sin(2 * wave) + 0.0021) * scale * gather
      seam.x += sign * Math.max(x - start - 0.007 * scale, -0.001 * scale)
      const along = smooth(0.007, 0.069, l)
      mid.lerp(seam, 1 - along)
      const overlap = 0.001 * scale * (1 - smooth(0, 0.007, l))
      mid.y += (puff - overlap) * c
      mid.z += (puff - overlap) * s
    }
    mid.y += extra * c
    mid.z += extra * s
    return mid
  }
  const regular = (lo: number, hi: number, n: number) => Array.from({length: n + 1}, (_, j) => mix(lo, hi, j / n))
  grid('sleeves', [start, ...regular(start + 0.007 * scale, stop, 70)], stations, (x, a) => arm(x, a), 0.31 * scale)
  grid(
    'seams',
    [start + 0.007 * scale, start + 0.008 * scale, start + 0.009 * scale],
    stations,
    (x, a) => arm(x, a, (0.00075 + 0.0011 * bell(((x - start) / scale - 0.008) / 0.00055)) * scale),
    0.31 * scale,
  )

  // Turned cuffs have an inner facing, a rolled edge and two separately
  // editable braid strips. Keep them round rather than following wrist bones.
  const base = measure(join),
    tip = measure(end)
  const cuffRadius = [2, 3].map(i => Math.max(base[i] + 0.012 * scale, tip[i] + 0.007 * scale) + ease)
  function cuff(v: number, a: number, extra = 0) {
    const x = join + v
    const t = v / width
    const flare = 0.0016 * scale * t * t
    return new Vector3(
      sign * x,
      mix(base[0], tip[0], t) + (cuffRadius[0] + extra + flare) * Math.cos(a),
      mix(base[1], tip[1], t) + (cuffRadius[1] + extra + flare) * Math.sin(a),
    )
  }
  const rim = 0.002 * scale
  const outer = [-rim, -0.8 * rim, 0, 0.012 * scale, width - 0.008 * scale, width, width + 0.8 * rim, width + rim]
  grid('cuffs', outer, stations, (v, a) => cuff(v, a, v < 0 ? v : Math.min(0, width - v)), 0.235 * scale)
  grid('seams', [-rim, width + rim], stations, (v, a) => cuff(v, a, -rim), 0.235 * scale, true)
  for (const fraction of [0.145, 0.302]) {
    const center = width * fraction,
      w = width * 0.045
    grid(
      'trim',
      [center - w, center - 0.73 * w, center + 0.73 * w, center + w],
      stations,
      (v, a) => cuff(v, a, (0.0004 + 0.00045 * bell((v - center) / w)) * scale),
      0.235 * scale,
    )
  }
  // Back placket laps over the braid. A low domed button fastens its end.
  const placket = -1.13
  const tab = regular(0.01 * width, 0.97 * width, 12)
  function overlap(v: number, u: number, extra: number) {
    const taper = 0.21 * smooth(0.67, 0.97, v / width)
    return cuff(v, placket + (u - 0.5) * (0.73 - taper), extra * scale)
  }
  grid('cuffs', tab, 10, (v, a, u) => overlap(v, u, 0.0021), 0.03 * scale)
  // Bind the short edges as well as the sides so that the braid visibly
  // tucks under the placket in profile.
  for (const edge of [0, 1]) {
    grid(
      'seams',
      tab,
      2,
      (v, a, u) => overlap(v, edge + (edge ? 1 : -1) * 0.021 * u, mix(0.0021, 0, u)),
      0.001 * scale,
      edge === 0,
    )
    const at = edge ? tab.at(-1)! : tab[0]
    grid(
      'seams',
      [0, 0.001 * scale],
      10,
      (v, a, u) => overlap(at + (edge ? 1 : -1) * v, u, 0.0021 - (2.1 * v) / scale),
      0.03 * scale,
      edge === 0,
    )
  }
  const button = cuff(0.47 * width, placket, 0.0021 * scale),
    r = 0.0063 * scale
  const radial = new Vector3(0, Math.cos(placket), Math.sin(placket)),
    across = new Vector3(0, -radial.z, radial.y)
  const axis = new Vector3(sign, 0, 0)
  function fastener(region: string, profile: number[][]) {
    grid(
      region,
      profile.map(([height]) => height * 0.001 * scale),
      24,
      (v, a, u, k) => {
        const radius = r * profile[k][1]
        return button
          .clone()
          .addScaledVector(axis, radius * Math.cos(a))
          .addScaledVector(across, radius * Math.sin(a))
          .addScaledVector(radial, v)
      },
      tau * r,
      true,
    )
  }
  fastener('seams', [
    [-0.3, 1.14],
    [0.3, 1.12],
    [0.55, 0.9],
  ])
  fastener('buttons', [
    [0.2, 0.98],
    [0.9, 1],
    [1.45, 0.95],
    [1.8, 0.85],
    [1.91, 0.74],
    [2, 0.67],
    [2.6, 0.44],
    [2.8, 0.01],
  ])
}

export function jacketSleeves(
  builder: PanelBuilder,
  body: Pick<WardrobeBody, 'jointNames'>,
  frame: CutFrame,
  item: Pick<GarmentItem, 'regions'>,
): void {
  for (const sign of [1, -1]) sleeve(builder, body, frame, item, sign)
}
