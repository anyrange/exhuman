// Tailored collar stand, shoulder facing and crossed lapels. Each colour
// change is a cut in the mesh, so the braid follows the same deformed edge
// as the wool underneath it even at grazing angles.
import type {WardrobeBody} from '../types/conform.ts'
import type {CutFrame, CutRegions, PanelBuilder} from '../types/garments.ts'
import type {GarmentItem} from '../types/state.ts'
import {CatmullRomCurve3, Vector3} from 'three'

const mix = (a: number, b: number, t: number) => a + (b - a) * t
const steps = (n: number) => Array.from({length: n + 1}, (_, i) => i / n)

// u runs along the edge and v inward from the exposed edge.
// A second strip closes the turned edge back towards the underlying cloth.
function facing(
  b: PanelBuilder,
  region: string,
  width: number,
  length: number,
  columns: number[],
  rows: number[],
  point: (u: number, v: number) => number[],
  bands: Record<number, string> = [],
  thickness: number | ((p: number[], u: number, v: number) => number[]) = 0.0024,
) {
  const grid = rows.map(v => columns.map(u => point(u, v)))
  const row = (i: number, key: string) => grid[i].map((p, j) => b.vertex(key, p, columns[j] * width, rows[i] * length))
  let prev!: number[], prevKey: string | undefined
  for (let i = 0; i < rows.length - 1; i++) {
    const key = bands[i] || region
    if (key !== prevKey) prev = row(i, key)
    const next = row(i + 1, key)
    for (let j = 1; j < columns.length; j++) b.quad(prev[j - 1], prev[j], next[j], next[j - 1])
    prev = next
    prevKey = key
  }
  const rim: {p: number[]; u: number; v: number}[] = []
  const push = (i: number, j: number) => rim.push({p: grid[i][j], u: columns[j], v: rows[i]})
  const top = rows.length - 1,
    end = columns.length - 1
  for (let j = 0; j < end; j++) push(0, j)
  for (let i = 0; i < top; i++) push(i, end)
  for (let j = end; j > 0; j--) push(top, j)
  for (let i = top; i >= 0; i--) push(i, 0)
  let last: {outerID: number; innerID: number; p: number[]} | undefined,
    arc = 0
  for (const {p, u, v} of rim) {
    const inner = typeof thickness === 'number' ? [p[0], p[1], p[2] - thickness] : thickness(p, u, v)
    if (last) arc += Math.hypot(last.p[0] - p[0], last.p[1] - p[1], last.p[2] - p[2])
    const outerID = b.vertex('seams', p, arc, 0),
      innerID = b.vertex('seams', inner, arc, 0.0024)
    if (last) b.quad(outerID, last.outerID, last.innerID, innerID)
    last = {outerID, innerID, p}
  }
}

function stand(
  b: PanelBuilder,
  body: Pick<WardrobeBody, 'jointNames'>,
  frame: Pick<CutFrame, 'joints'>,
  height: number,
) {
  const s = b.scale,
    waist = b.waist
  const neck = body.jointNames.indexOf('neck_01')
  const axis = neck >= 0 ? frame.joints[3 * neck + 2] : 0.007 * s
  // Draft half profiles in mm from the open front corner to centre back.
  // The stand is shaped, inclining towards the neck above the shoulder.
  function profile(half: number[][]) {
    const pts = [
      ...half,
      ...half
        .slice(0, -1)
        .reverse()
        .map(([x, y, z]) => [-x, y, z]),
    ]
    return new CatmullRomCurve3(
      pts.map(([x, y, z]) => new Vector3(0.001 * s * x, waist + 0.001 * s * y, axis + 0.001 * s * z)),
    )
  }
  const base = profile([
    [34, 281, 77],
    [51, 298, 58],
    [63, 316, 32],
    [65, 329, -4],
    [55, 331, -41],
    [30, 333, -59],
    [0, 334, -65],
  ])
  const rim = profile([
    [29, 317, 56],
    [44, 328, 46],
    [54, 345, 29],
    [55, 355, 3],
    [45, 361, -21],
    [25, 363, -36],
    [0, 364, -40],
  ])
  const rows = [0, 0.04, 0.07, 0.22, 0.48, 0.75, 0.88, 0.91, 0.97, 1]
  facing(
    b,
    'collar',
    0.337 * s,
    0.037 * height * s,
    steps(60),
    rows,
    (u, v) => {
      const foot = base.getPoint(u),
        top = rim.getPoint(u)
      const p = foot.clone().lerp(top, v)
      p.y = foot.y + (top.y - foot.y) * height * v
      const rounding = Math.max(0, 1 - 32 * Math.min(u, 1 - u)) ** 2
      p.y += 0.003 * s * rounding * (1 - 2 * v)
      const delta = s * (0.0016 * Math.sin(Math.PI * v) + 0.0007 * (v === 0.97 || v === 0.04 ? 1 : 0))
      return [p.x + delta * Math.sin(u * 5 + 0.64), p.y, p.z + delta * Math.cos(u * 5 + 0.64)]
    },
    {1: 'seams', 6: 'seams'},
    p => {
      const f = 0.003 / Math.max(0.01, Math.hypot(p[0], p[2] - axis))
      return [p[0] * (1 - f), p[1], mix(p[2], axis, f)]
    },
  )
}

export function jacketCollar(
  builder: PanelBuilder,
  body: Pick<WardrobeBody, 'jointNames'>,
  frame: Pick<CutFrame, 'joints'>,
  item: Pick<GarmentItem, 'regions'>,
): void {
  const b = builder,
    s = b.scale
  const height = Math.min(1.65, Math.max(0.45, ((item.regions as CutRegions).collar.fit.height ?? 100) * 0.01))
  stand(b, body, frame, height)
  function front(x: number, y: number, lift: number) {
    x *= 0.001 * s
    y = b.waist + y * 0.001 * s
    return [x, y, b.surface!(x, y) + lift * 0.001 * s]
  }
  const braid = (side: boolean, depth: number) => (p: number[], u: number, v: number) => [
    p[0] + 0.0007 * s * (u * 2 - 1),
    p[1] - 0.0017 * s * (side ? u : 1 - v),
    p[2] - depth * s,
  ]
  const stripes = {2: 'trim', 4: 'trim'}
  // Stripe direction follows the fall of the grain over the shoulder.
  facing(
    b,
    'lapel',
    0.081 * s,
    0.074 * s,
    steps(15),
    [0, 0.04, 0.105, 0.17, 0.235, 0.3, 0.42, 0.55, 0.69, 0.83, 1],
    (u, v) => {
      const x = mix(-125 + 10 * u, -58 + 30 * u, v)
      const top = ((b.neckY!(x * 0.001 * s) - b.waist) * 1000) / s - 2
      const y = mix(top, 251 + 6 * v, u)
      return front(x, y, 4 + 2 * u + 2 * Math.sin(Math.PI * v))
    },
    stripes,
    braid(true, 0.0024),
  )
  // Small folded return under the bow on the wearer's left.
  facing(
    b,
    'lapel',
    0.055 * s,
    0.078 * s,
    steps(9),
    steps(12),
    (u, v) => {
      const x = mix(56 + 50 * u, 23 + 18 * u, v)
      const y = mix(193 + 29 * u, 277 + 4 * u, v)
      return front(x, y, 4 + 2.5 * Math.sin(Math.PI * u) + 1.5 * (1 - v))
    },
    [],
    braid(false, 0.0025),
  )
  // Asymmetric fly laid over both facings, with a rolling upper edge and
  // two independent 4.5 mm ribbons. Preserve the slight dip over the chest.
  facing(
    b,
    'lapel',
    0.157 * s,
    0.075 * s,
    steps(27),
    [0, 0.035, 0.095, 0.16, 0.223, 0.288, 0.37, 0.47, 0.58, 0.68, 0.78, 0.86, 0.93, 1],
    (u, v) => {
      const x = mix(-89 + 155 * u, -37 + 79 * u, v)
      const y = mix(214 - 21 * u - 2 * Math.sin(Math.PI * u), 285 - 4 * u - 3 * Math.sin(Math.PI * u), v)
      const lift = 10.8 + 2.2 * Math.sin(Math.PI * u) + 1.6 * Math.sin(Math.PI * v) - 2 * v
      return front(x, y, lift)
    },
    stripes,
    braid(false, 0.003),
  )
}
