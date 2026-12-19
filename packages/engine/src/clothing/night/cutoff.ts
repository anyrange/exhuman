import {Vector3} from 'three'
import type {MeshStandardMaterial} from 'three'
import type {
  ClothTree,
  CutoffPanel,
  CutoffRegions,
  GridPanel,
  GridSample,
  NightBody,
  NightBuilder,
  NightCut,
  NightFrame,
  NightGridBuilder,
  NightItem,
} from '../../types/B17.ts'
import {bodyColliders} from '../cloth-contact.ts'
import {grid, settle, crease, bell, mix, smooth, snap} from '../sand-finish.ts'

const {PI, sin, cos, sqrt, abs} = Math
const denim = (name: string, color: string) => ({
  name,
  fabric: 'denim',
  color,
  material: {weaveNormalStrength: 0.42, weaveContrast: 0.13, weaveTiling: 32, roughness: 0.77},
})
export const regions = {
  whole: {...denim('Whole', '#1e1e1f'), fit: {ease: 0, length: 100}},
  legs: denim('Denim', '#1e1e1f'),
  pockets: denim('Patch pockets', '#1b1b1c'),
  waistband: {...denim('Waistband', '#1b1b1c'), fit: {height: 50}},
  seams: denim('Felled seams', '#212122'),
  stitch: {name: 'Topstitch', fabric: 'woven', color: '#686663'},
  fringe: {name: 'Loose threads', fabric: 'woven', color: '#a8a6a1', fit: {scale: 100}},
  snaps: {name: 'Button and rivets', fabric: 'woven', color: '#a39480', material: {metalness: 0.85, roughness: 0.42}},
}

// The front and back quarters meet along the rise, fan out at the fork,
// and share one side seam all the way down to the unfinished edge.
const columns = 60,
  rows = 56,
  fork = 49
// Omit one course under the torn weft. Keep all vertices on both lips
// so they can still be fitted and sewn in the same pass as the legs.
const ripRow = 46
const tear = (sign: number): [number, number] => (sign > 0 ? [34, 47] : [35, 49])
const mouth = (t: number): [number, number] => [
  0.376 + t * 0.624,
  0.177 + 0.155 * sqrt(t) * (1.62 - 0.62 * t) + 0.021 * sin(PI * t),
]
function torn(b: NightBuilder, sign: number): NightGridBuilder {
  const start = b.positions.length / 3
  const [ripStart, ripEnd] = tear(sign)
  return {
    vertex: b.vertex,
    quad(a, i, c, d) {
      const n = a - start,
        x = n % (columns + 1)
      if (Math.floor(n / (columns + 1)) !== ripRow || x < ripStart || x >= ripEnd) b.quad(a, i, c, d)
    },
  }
}
export function cut(b: NightBuilder, body: NightBody, frame: NightFrame, item: NightItem): void {
  const {whole, waistband, fringe} = item.regions as unknown as CutoffRegions,
    panels: CutoffPanel[] = []
  const hip = body.jointNames.indexOf('thigh_l') * 3
  const mm = (b.waist - frame.joints[hip + 1]) / 186,
    width = frame.joints[hip] / (86.4 * mm)
  const ease = whole.fit.ease * 0.55,
    length = (whole.fit.length - 100) * 0.88,
    rise = (waistband.fit.height - 50) * 0.58
  for (const sign of [-1, 1])
    for (const face of [1, -1]) {
      const front = face === 1
      const panel = grid(
        front ? torn(b, sign) : b,
        'legs',
        columns,
        rows,
        (u: number, v: number, i: number, j: number) => {
          const a = u * PI * 0.5,
            r = sin(a),
            s = cos(a)
          const top = 98 - 22 * r * r - (front ? 0 : 36 * s * s * (1 - smooth((j - 16) / 28))) - rise
          const hem =
            315 -
            42 * u +
            (front ? -5 : 13) * sin(PI * u) +
            length -
            8 * bell(u / 0.162) +
            (1.1 * sin(41 * u + sign) + 0.86 * sin(75 * u + 2 * face) + 0.64 * sin(96 * u)) * sin(PI * u)
          const h = mix(top, hem, v),
            seat = smooth((h - 90) / 155)
          const side = 121 + 51 * (1 - Math.exp(-Math.max(0, h - 61) / 99)) + 4 * seat
          const mid = mix(23, 4, smooth((h - 80) / 138))
          const depth = front
            ? 120 - 0.068 * h + 9 * seat - 13 * bell((h - 233) / 42) * bell(u / 0.23)
            : -46 - 65 * smooth((h - 59) / 164) + 23 * bell((h - 218) / 77) * bell(u / 0.225)
          const around = PI * u,
            turn = smooth((j - 33) / (fork - 33))
          const inseam = 5 * smooth((j - fork) / (rows - fork))
          const x = mix(side * r, mix(inseam, side, 0.5 - 0.5 * cos(around)), turn)
          const thigh = front ? 117 : -96 + 25 * smooth((h - 263) / 54)
          const z = mix(mix(mid, depth, sqrt(1 - r ** 2.55)), mix(mid, thigh, sin(around)), turn)
          return new Vector3(
            sign * mm * (x * width + ease * r),
            b.waist - h * mm,
            mm * (z + face * ease * s * mix(1, smooth(u / 0.18), turn)),
          )
        },
        sign === face,
      ) as unknown as CutoffPanel
      panel.fitWeight = (u, v) => smooth((1 - u) / 0.12) * smooth(u / 0.19) * (front ? 0.27 : 0.84)
      panel.fold = (u, v, p) => {
        const h = (b.waist - p.y) / mm,
          r = abs(p.x) / mm / 168
        // Stress radiates from the fly, with shorter creases where the
        // exposed leg relaxes below the pocket. Each side pulls differently.
        const skew = sign * (2.1 * sin(7 * r) + 0.9 * cos(14 * r))
        const upper = h + 25 * r - 180 + skew
        const middle = h + 37 * r - 214 + 9 * sin(PI * r) + 0.56 * skew
        const inner = h + 48 * r - 253 + 13 * sin(PI * r) + 2 * sin(9 * r + sign) + sign * 4.7 * bell((r - 0.15) / 0.32)
        const lower = h + 40 * r - 272 + 17 * sin(PI * r) + skew + sign * 3.2 * bell((r - 0.24) / 0.23)
        const secondary =
          sign < 0
            ? 2.8 * crease((inner - 11 + 17 * r) / 4.7) * bell((r - 0.29) / 0.14)
            : 3.5 * crease((lower - 14 + 22 * r) / 5.4) * bell((r - 0.42) / 0.19)
        const whiskers =
          4.1 * crease(upper / 6.3) * bell((r - 0.52 - sign * 0.097) / 0.31) +
          6.9 * crease(middle / (8.1 - 3.2 * r)) * bell((r - 0.62 - sign * 0.058) / 0.46) +
          6.7 * crease(inner / (5.1 + 2.6 * r)) * bell((r - 0.38 + sign * 0.056) / 0.385) +
          4.8 * crease(lower / (5.4 + 1.3 * r)) * bell((r - 0.24 - sign * 0.057) / 0.33) +
          secondary +
          3.2 * crease((h + 15 * r - 272 + 4 * sin(9 * r + sign)) / 5.3) * bell((r - 0.34) / 0.36)
        // Pressing out a felled seam interrupts the compression folds.
        // Let only the longer diagonal pulls reach around the hip.
        const pull = front
          ? 2.2 * crease((h - 206 - 29 * (u - 1) + sign * 5) / 6)
          : 1.33 * crease((h - 204 + 45 * (u - 1) + sign * 5) / 6.6)
        const seam = 1.5 * bell((u - 0.956) / 0.023) - 1.7 * bell((u - 0.986) / 0.021)
        const seat = front ? 0 : 3.2 * smooth((v - 0.87) / 0.126) * bell((u - 0.49) / 0.26)
        const flare = 7.35 * smooth((v - 0.762) / 0.238) * bell((u - 0.931) / 0.196)
        return (
          seat +
          flare +
          smooth((1 - v) / 0.1) *
            smooth(u / 0.065) *
            (seam +
              pull * bell((u - 1) / 0.18) +
              smooth((1 - u) / 0.338) *
                (front ? whiskers : 1.5 * crease((h - 39 * u - 225) / 7) * bell((u - 0.78) / 0.28)))
        )
      }
      panel.front = front
      panel.sign = sign
      panels.push(panel)
    }
  settle(b, panels, bodyColliders(body, frame)[0].tree, 0.0035 + Math.max(0, ease) * 0.00052)
  for (const panel of panels) {
    const [ripStart, ripEnd] = tear(panel.sign)
    if (panel.front)
      for (let j = ripRow - 7; j <= ripRow + 8; j++)
        for (let i = ripStart - 7; i <= ripEnd + 7; i++) {
          const t = (i - ripStart) / (ripEnd - ripStart),
            d = j - ripRow - 0.5
          const {p, id, normal} = panel[j][i]
          // Deform the surrounding grain along with the lips. The longer
          // left slash climbs away from the fly as its outer corner lifts.
          const left = panel.sign < 0
          const stretch = (t > 0 && t < 1 ? sin(t * PI) ** (left ? 0.38 : 0.51) : 0) * bell(d / 2.1)
          const slope = left
            ? (19 * (t - 0.5) - 2) *
              bell((t - 0.5) / 0.68) *
              bell(d / 4.6) *
              smooth((1 - abs(t - 0.5)) / 0.47) *
              smooth((7.5 - abs(d)) / 4)
            : 0
          p.y += 0.001 * (slope - Math.sign(d) * stretch * ((left ? 5.48 : 4.58) + 0.57 * cos(i * 7 + j * 4)))
          p.addScaledVector(normal, 0.0018 * stretch)
          p.toArray(b.positions, 3 * id)
        }
    finishQuarter(b, panel, fringe.fit.scale * 0.01)
  }
}

// Place the details directly in the relaxed panel frame. Derive both the
// pocket lip and the stitching on top of it from the same path.
function finishQuarter(b: NightBuilder, panel: CutoffPanel, fray: number): void {
  const {front, sign, flip} = panel
  let seed = (front ? 73 : 94) + sign
  const random = () => (seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296
  const sample = (u: number, v: number, lift = 0) => {
    const x = Math.min(columns, Math.max(0, u * columns)),
      y = Math.min(rows, Math.max(0, v * rows))
    const i = Math.min(columns - 1, Math.floor(x)),
      j = Math.min(rows - 1, Math.floor(y))
    function at(key: 'p' | 'normal'): Vector3 {
      const row = (k: number) => panel[k][i][key].clone().lerp(panel[k][i + 1][key], x - i)
      return row(j).lerp(row(j + 1), y - j)
    }
    const normal = at('normal').normalize()
    return {p: at('p').addScaledVector(normal, lift * 0.001), normal}
  }
  const point = (u: number, v: number, lift?: number) => sample(u, v, lift).p
  const line = (
    name: string,
    path: (t: number) => [number, number, number?],
    width: number,
    lift: number,
    n = 30,
  ): void => {
    const points = Array.from({length: n + 1}, (_, i) => sample(...path(i / n)))
    const cross = points.map(({normal}, i) =>
      new Vector3()
        .subVectors(points[Math.min(n, i + 1)].p, points[Math.max(0, i - 1)].p)
        .cross(normal)
        .normalize(),
    )
    const flat = name !== 'seams'
    const welt = [
      [-0.5, -0.34, 0.68],
      [-0.46, 0.26, 0.29],
      [-0.37, 0.91, 0.02],
      [-0.24, 0.82, 0.24],
      [0.18, 1, 0.05],
      [0.4, 0.8, 0.18],
      [0.5, -0.39, 0.76],
    ]
    const strip = grid(
      b,
      name,
      n,
      flat ? 1 : welt.length - 1,
      (u: number, v: number, i: number, j: number) => {
        const {p, normal} = points[i]
        const [across, h] = flat ? [v - 0.5, 0] : welt[j]
        const relief = flat ? lift : h * (lift + 1.12 + 0.16 * sin(2.6 * i) + 0.15 * cos(4 * i))
        const drift = flat ? 0.16 * sin(i * 2.92) + 0.094 * cos(i * 1.3) : 0
        return p
          .clone()
          .addScaledVector(cross[i], (width * across + drift) * 0.001)
          .addScaledVector(normal, relief * 0.001)
      },
      true,
    ) as unknown as GridPanel
    for (const [j, row] of strip.entries())
      for (const [i, vertex] of row.entries()) {
        // Carry stitch phase across both sides when the outside of a
        // curve consumes a little more thread. Keep the seam bead distinct.
        if (flat) b.uv[2 * vertex.id] = b.uv[2 * strip[0][i].id]
        else {
          b.uv[2 * vertex.id + 1] = j * 0.00114
          b.occlusion[vertex.id] = welt[j][2]
        }
      }
  }
  for (const [j, row] of panel.entries())
    for (const [i, pt] of row.entries()) {
      const u = i / columns,
        v = j / rows
      // Store each quarter in its own UV island, at physical textile scale.
      b.uv[pt.id * 2] = (front ? 0 : 1) + sign * 0.236 * u
      b.uv[pt.id * 2 + 1] = 0.21 * v
      const seam =
        0.52 * bell((v - 0.16) / 0.04) +
        0.58 * bell((1 - u) / 0.033) +
        0.55 * bell(u / 0.047) +
        0.36 * bell((1 - v) / 0.04)
      let shade = 0.17 + 0.26 * bell((v - 0.32 + 0.116 * u) / 0.027)
      if (!front) {
        // Contact darkening just outside the sewn sides of the patch.
        shade +=
          0.46 * bell((u - 0.753 + 0.134 * (v - 0.31)) / 0.045) * smooth((v - 0.276) / 0.08) * smooth((0.69 - v) / 0.1)
      }
      if (front) {
        const fly = 0.58 * bell((u - 0.086) / 0.027) * smooth((0.65 - v) / 0.17)
        const pocket =
          0.73 * bell((v - mouth(Math.max(0, (u - 0.376) / 0.624))[1] + 0.013) / 0.038) * smooth((u - 0.323) / 0.06)
        const tension = smooth((v - 0.46) / 0.38) * bell(u / 0.356)
        shade = (sign > 0 ? fly : 0) + pocket + 1.05 * tension + 0.38 * bell((v - 0.19) / 0.15)
      }
      b.occlusion[pt.id] = Math.min(0.96, seam + shade + 1.28 * b.occlusion[pt.id])
    }

  grid(b, 'waistband', columns, 10, (u: number, v: number) => point(u, v * 0.16, 1.4 + 0.65 * sin(PI * v)), flip)
  // Turn both edges back to the panel, closing the narrow gaps visible in profile.
  for (const edge of [0, 0.16]) {
    grid(b, 'waistband', columns, 3, (u: number, v: number) => point(u, edge, mix(-0.5, 1.5, v)), flip === (edge === 0))
  }
  for (const v of [0.005, 0.155]) {
    line('seams', u => [u, v], 3.8, 1.42, columns)
    line('stitch', u => [u, v === 0.005 ? 0.025 : 0.137], 0.76, 2.35, columns)
  }
  const loop = (u: number) => {
    const arch = (t: number) => 3.2 * sin(PI * t) * smooth(t / 0.12) - 1.9 * smooth((t - 0.83) / 0.17)
    const section = [
      [-0.46, 1.39],
      [-0.5, 2.3],
      [-0.43, 3.32],
      [-0.25, 3.1],
      [0.25, 3.1],
      [0.43, 3.32],
      [0.5, 2.3],
      [0.46, 1.39],
      [-0.46, 1.39],
    ]
    grid(
      b,
      'waistband',
      8,
      14,
      (x: number, y: number, i: number) => point(u + section[i][0] * 0.052, y * 0.188, section[i][1] + arch(y)),
      flip,
    )
    for (const k of [-1, 1]) line('stitch', t => [u + 0.019 * k, t * 0.188, arch(t)], 0.73, 3.46, 14)
  }
  loop(front ? 0.315 : 0.195)
  if (!front) loop(0.87)

  if (front) {
    line('seams', mouth, 11, 1.61, 45)
    for (const offset of [-0.006, 0.017])
      line(
        'stitch',
        t => {
          const [u, v] = mouth(t)
          return [u, v + offset]
        },
        1.02,
        2.98,
        45,
      )
    for (const t of [0.009, 0.957]) snap(b, sample(...mouth(t)), 0.00275, 0.00235)
    line('seams', v => [0.996, mix(0.16, 1, v)], 7, 0.85, 48)
    line('stitch', v => [0.985, mix(0.17, 0.978, v)], 0.88, 2.54, 48)
    if (sign > 0) {
      snap(b, sample(0.018, 0.081), 0.0075, 0.0026)
      const fly = (t: number) => 0.086 * cos(smooth((t - 0.62) / 0.42) * 1.49)
      const path = (u: number, v: number): [number, number, number] => [
        0.001 + u * (fly(v) + 0.017),
        0.155 + v * 0.462,
        -0.17 + (1.88 + 0.18 * sin(43 * v)) * sin(PI * u) ** 0.45 * smooth((1 - v) / 0.14),
      ]
      const flap = grid(
        b,
        'seams',
        12,
        34,
        (u: number, v: number) => point(...path(u, v)),
        flip,
      ) as unknown as GridPanel
      for (const row of flap) for (const [i, pt] of row.entries()) b.occlusion[pt.id] = 0.49 * bell((i - 10) / 1.7)
      for (const u of [0.72, 0.87]) line('stitch', v => path(u, mix(0.025, 0.955, v)), 0.83, 0.35, 42)
      line('seams', v => [0.004, mix(0.156, 0.82, v), -0.96 * smooth((v - 0.79) / 0.21)], 6, 1.02, 40)
    }
  } else {
    line('seams', t => [t, 0.32 - 0.116 * t], 7, 0.65, columns)
    line('stitch', t => [t, 0.315 - 0.116 * t], 0.85, 2.03, columns)
    if (sign < 0) {
      line('seams', t => [0.006, mix(0.16, 0.674, t)], 8, 0.5, 40)
      line('stitch', t => [0.012, mix(0.16, 0.674, t)], 0.8, 1.74, 40)
    }
    const pocket = (x: number, y: number): [number, number] => [
      0.19 + 0.548 * x + 0.046 * y * (1 - 2 * x) + 0.096 * y ** 4 * (1 - x),
      0.395 - 0.078 * x + y * (0.314 + 0.116 * (1 - abs(2 * x - 1))),
    ]
    // Bar tacks pin the pocket corners to the seat. Sink the topstitch
    // there as well so there is no floating edge in a grazing view.
    const tack = (x: number, y: number) => -1.94 * bell(Math.min(x, 1 - x) / 0.086) * bell(Math.min(y, 1 - y) / 0.128)
    const patchEdge = (x: number, y: number): [number, number, number] => [...pocket(x, y), tack(x, y)]
    const patch = grid(
      b,
      'pockets',
      34,
      22,
      (x: number, y: number) =>
        point(...pocket(x, y), 2.63 + tack(x, y) + 1.57 * sin(PI * x) * sin(PI * y) + 1.06 * crease((y - 0.1) / 0.048)),
      flip,
    ) as unknown as GridPanel
    for (const [j, row] of patch.entries())
      for (const [i, pt] of row.entries()) {
        b.occlusion[pt.id] = 0.2 + 0.39 * bell((j - 3) / 1.2) + 0.38 * bell(Math.min(i, 34 - i, 22 - j) / 1.6)
      }
    const edges: ((t: number) => [number, number])[] = [t => [t, 0], t => [0, t], t => [t, 1], t => [1, t]]
    for (const edge of edges) {
      line('seams', t => patchEdge(...edge(t)), 7.8, 2.59)
      for (const margin of [0.032, 0.081])
        line(
          'stitch',
          t => patchEdge(...(edge(t).map(x => mix(margin, 1 - margin, x)) as [number, number])),
          0.95,
          3.78,
        )
    }
  }
  // The cut edge has an exposed cross section and a short underside.
  // Vary the roll radius along the edge where the yarn has unraveled.
  const rim = [
    [-6.9, -0.6, 0.57],
    [-4.8, 1.44, 0.24],
    [-2.1, 2.52, 0.08],
    [0.65, 2.28, 0.19],
    [1.92, 0.78, 0.32],
    [1.53, -1.17, 0.4],
    [-0.11, -1.75, 0.65],
    [-5, -1.58, 0.78],
  ]
  const ends = Array.from({length: 121}, (_, i) => {
    const u = i / 120,
      {p, normal} = sample(u, 1)
    return {
      p,
      normal,
      down: p.clone().sub(point(u, 0.967)).normalize(),
      width: 0.9 + 0.21 * random() + 0.135 * sin(62 * u),
    }
  })
  const raw = grid(
    b,
    'seams',
    120,
    rim.length - 1,
    (u: number, v: number, i: number, j: number) => {
      const {p, normal, down, width} = ends[i]
      return p
        .clone()
        .addScaledVector(down, rim[j][0] * 0.001 * width)
        .addScaledVector(normal, rim[j][1] * width * 0.001)
    },
    flip,
  ) as unknown as GridPanel
  for (const [j, row] of raw.entries()) for (const pt of row) b.occlusion[pt.id] = rim[j][2]

  // A broken bundle tapers, twists and sags away from the underlying cloth.
  function yarn(n: number, shade: number, run: GridSample, steps = 1, exposed = false): void {
    const thread = grid(b, 'fringe', n, steps, run, flip) as unknown as GridPanel
    for (const [j, row] of thread.entries())
      for (const vertex of row) {
        b.occlusion[vertex.id] = Math.min(0.94, shade + 0.21 * random())
        // Reserve a separate strip of the yarn UVs for bleached crossing threads.
        if (exposed) {
          b.uv[2 * vertex.id] += 0.25
          b.uv[2 * vertex.id + 1] = (0.002 * j) / steps
        }
      }
  }
  for (let i = 0; i < 343; i++) {
    const u = (i + random()) / 343
    const {p, normal} = sample(u, 1)
    const across = point(u + 0.004, 1)
      .sub(point(u - 0.004, 1))
      .normalize()
    const down = p.clone().sub(point(u, 0.974)).normalize()
    const group = 0.5 + 0.5 * sin(u * 133 + sin(39 * u) + sign)
    const long = front && sign < 0 ? 19 * bell((u - 0.452) / 0.018) : 0
    const drop = fray * (1.95 + random() ** 1.44 * (4.3 + group * 3.85 + long))
    const skew = (random() - 0.5) * 6 + 4 * sin(108 * u + sign)
    const width = 0.3 + 1.23 * random() ** 2,
      curve = 2.1 * random() - 1
    const roll = 2.17 + 1.5 * random(),
      shade = 0.39 + 0.51 * random()
    yarn(3, shade, (t, w) => {
      const r = sin(PI * t),
        twist = (w - 0.5) * width * (1.16 - 0.69 * t)
      return p
        .clone()
        .addScaledVector(across, 0.001 * (skew * t + curve * r + twist * cos(0.8 * t)))
        .addScaledVector(normal, 0.001 * (roll + 0.89 * r + twist * sin(0.8 * t)))
        .addScaledVector(down, 0.001 * mix(-2.75, drop, t))
    })
  }
  // The longest loose bunches leave the edge together before splitting
  // under gravity. Keep several strands broad enough to survive minification.
  const bunches = front
    ? sign < 0
      ? [
          [0.45, 22],
          [0.64, 11],
          [0.91, 14],
          [0.955, 12],
        ]
      : [
          [0.31, 10],
          [0.702, 13],
          [0.89, 15],
          [0.95, 13],
        ]
    : [
        [0.39, 10],
        [0.805, 11],
      ]
  for (const [u, length] of bunches) {
    const {p, normal} = sample(u, 1)
    const across = point(u + 0.01, 1)
      .sub(point(u - 0.01, 1))
      .normalize()
    const drift = (u > 0.88 ? 10 : 4) + random() * 4
    for (let j = 0; j < 7; j++) {
      const width = 0.62 + 0.94 * random(),
        split = (random() - 0.5) * 9
      const drop = fray * length * (0.59 + 0.47 * random())
      yarn(6, 0.42 + 0.43 * random(), (t, w) => {
        const swing = sin(PI * t),
          twist = (w - 0.5) * width * (1.24 - 0.73 * t)
        const lateral = (j - 3) * 0.67 + split * t * t + drift * t + 1.6 * swing + twist
        const tip = p
          .clone()
          .addScaledVector(across, 0.001 * lateral)
          .addScaledVector(normal, 0.001 * (1.88 + 2.7 * swing + t * (u > 0.88 ? 8 : 3)))
        tip.y += 0.001 * mix(3, -drop, t)
        return tip
      })
    }
  }
  // Short slack loops of weft catch on adjacent tufts.
  for (let i = 0; i < 125; i++) {
    const u = i / 128,
      span = 0.009 + 0.043 * random(),
      lift = 2.21 + 1.03 * random()
    const width = 0.31 + 0.49 * random(),
      drop = fray * (1 + 5 * random())
    yarn(4, 0.39 + 0.48 * random(), (t, w) => {
      const x = Math.min(1, u + t * span)
      const {p, normal} = sample(x, 1)
      const arc = sin(t * PI)
      p.y += 0.001 * (2.5 + (w - 0.5) * width - drop * arc)
      return p.addScaledVector(normal, 0.001 * (lift + 0.7 * arc))
    })
  }
  if (!front) return
  const [ripStart, ripEnd] = tear(sign)
  // The narrow wear patch above the principal tear retains its dark
  // backing. The two surviving strands below bridge a real opening.
  for (const low of [false, true]) {
    const left = low ? ripStart / columns : 0.564,
      right = low ? ripEnd / columns : 0.695
    const path = (t: number) => mix(left, right, t)
    const y = (t: number) =>
      low ? (ripRow + 0.5) / rows : (sign > 0 ? 0.56 : 0.533) - (sign > 0 ? 0.014 : 0.046) * (t - 0.5)
    const lip = (t: number, k: number): [number, number] => [
      path(t),
      y(t) + k * (low ? 0.011 : 0.028) + 0.002 * sin(29 * t + k),
    ]
    for (const k of [-1, 1]) {
      line('seams', t => lip(t, k), low ? 3.6 : 5, 1.56, 25)
      for (let i = 0; i < 70; i++) {
        const a = random(),
          l = 0.03 + 0.12 * random(),
          height = 2.25 + 1.4 * random()
        const width = 0.16 + random() * 0.56,
          frizz = random() * 2.39
        yarn(5, 0.23 + random() * 0.64, (x, w) => {
          const t = a + x * l - 0.036
          const [u, v] = lip(t, k)
          const p = point(u, v, 1.78 + (height - 1.5) * sin(PI * x) + 0.48 * sin(t * 24))
          p.y += 0.001 * ((w - 0.5) * width * (0.55 + 0.66 * sin(x * PI)) + frizz * (sin(x * 3 + 3 * i) - k * 0.44))
          return p
        })
      }
    }
    for (const edge of [left, right]) {
      line('seams', t => [edge + 0.002 * sin(t * 9), y(0.5) + (low ? 0.039 : 0.065) * (t - 0.5)], 3, 0.7, 12)
    }
    // A little more indigo survives in the left tear. Its lower layers
    // sit behind the two or three lightest weft strands.
    if (low && sign < 0) {
      const patch = grid(
        b,
        'seams',
        16,
        6,
        (x: number, v: number) => point(path(x), mix(0.819, 0.843, v), -1.21),
        flip,
      ) as unknown as GridPanel
      for (const row of patch) for (const pt of row) b.occlusion[pt.id] = 0.96
      // A few broken warp bundles caught under the upper lip pull free
      // toward the edge, revealing the darker weft in the slit.
      for (let i = 0; i < 56; i++) {
        const a = random(),
          k = i % 3 ? 1 : -1
        const [u, v] = lip(a, k)
        const {p, normal} = sample(u, v, 1.82 + 1.64 * random())
        const length = (2.74 + random() ** 2 * 9.7) * fray
        const width = 0.38 + 0.91 * random(),
          drift = 6 * random() - 2
        yarn(5, 0.4 + 0.37 * random(), (t, w) => {
          const q = p.clone().addScaledVector(normal, 0.001 * (1.64 * sin(PI * t) + t))
          q.x += 0.001 * (drift * t + (w - 0.5) * width * (1 - 0.68 * t))
          q.y -= 0.001 * t * length
          return q
        })
      }
    }
    const count = low ? (sign > 0 ? 2 : 3) : 7
    for (let i = 0; i < count; i++) {
      const offset = (i + 0.5) / count - 0.5,
        warp = random() * 0.79
      const width = low && sign > 0 ? 1.76 : 0.62 + random() * 0.76
      yarn(
        20,
        low && sign > 0 ? 0 : (low ? 0.82 : 0.31) + random() * 0.43,
        (t, w) => {
          const u = path(1.06 * t - 0.03)
          const arch = smooth(Math.min(t, 1 - t) * 13)
          const lift = (1.19 + 0.47 * sin(PI * w) + 0.43 * cos(6 * t)) * arch - 0.54
          const p = point(u, y(t) + offset * (low ? 0.013 : 0.052), lift)
          const slack = low && sign < 0 ? 0.82 * sin(9 * t + i * 3) + 0.18 * sin(25 * t) : 0.22 * sin(14 * t + i)
          p.y += 0.001 * ((w - 0.5) * width * (0.92 + 0.16 * cos(23 * t + 2 * i)) - warp * sin(t * PI) + slack)
          return p
        },
        2,
        low && sign > 0,
      )
    }
  }
}

// At very deep hip flexion the upper thigh and abdomen can meet on
// opposite sides of the same fold. A vertex-only projection can tunnel
// a whole face through the crease. Relax those faces before final contact.
export function pose(
  cut: NightCut,
  ref: NightFrame,
  frame: NightFrame,
  body: NightBody,
  positions: Float32Array,
): void {
  const joint = (name: string) => new Vector3().fromArray(frame.joints, 3 * body.jointNames.indexOf(name))
  const root = joint('pelvis'),
    left = joint('thigh_l'),
    right = joint('thigh_r')
  const across = left.clone().sub(right),
    scale = across.length() / 0.173
  const up = joint('spine_01').sub(root).normalize()
  const forward = new Vector3().crossVectors(across.normalize(), up).normalize()
  const l = joint('calf_l').sub(left).normalize(),
    r = joint('calf_r').sub(right).normalize()
  const reach = Math.min(l.dot(forward), r.dot(forward))
  const flex = smooth((reach - 0.93) / 0.03)
  if (!flex) return
  const tree = bodyColliders(body, frame)[0].tree as ClothTree
  const span = (columns + 1) * (rows + 1),
    mirror = 2 * span
  // The two front quarters share their centre-rise vertices.
  const weld = (i: number) =>
    i >= mirror && i <= mirror + fork * (columns + 1) && i % (columns + 1) === 0 ? i - mirror : i
  const active = new Uint8Array(cut.regions.length),
    faces: number[] = [],
    vertices: number[] = []
  const p = positions,
    t = cut.indices,
    local = new Vector3()
  for (let i = 0; i < p.length; i += 3) {
    const region = cut.regions[i / 3]
    if (region !== 'legs' && region !== 'stitch' && region !== 'seams') continue
    local.fromArray(p, i).sub(root)
    if (
      local.lengthSq() > (0.134 * scale) ** 2 ||
      abs(local.dot(up)) > 0.075 * scale ||
      local.dot(forward) < 0.043 * scale ||
      abs(local.dot(across)) > 0.074 * scale
    )
      continue
    if (weld(i / 3) === i / 3) vertices.push(i)
    active[i / 3] = 1
  }
  for (let j = 0; j < t.length; j += 3)
    if (active[t[j]] && active[t[j + 1]] && active[t[j + 2]]) {
      faces.push(weld(t[j]) * 3, weld(t[j + 1]) * 3, weld(t[j + 2]) * 3)
    }
  // When both knees sweep to one side, skinning can carry a whole
  // course into the closed crease between the thigh and lower torso.
  // Give the denim room to shear along with the lap before projecting.
  const sweep = Math.max(-1, Math.min(1, 2.3 * (l.dot(across) + r.dot(across))))
  const shift = across
    .clone()
    .multiplyScalar(0.024 * sweep)
    .addScaledVector(up, 0.017 * abs(sweep))
    .addScaledVector(forward, 0.008 * abs(sweep))
  // Further down the rise the cloth turns forward around the inner
  // thigh. Keep that turn continuous with the shear above the fold.
  const roll = across
    .clone()
    .multiplyScalar(0.016 * sweep)
    .addScaledVector(up, 0.002 * abs(sweep))
    .addScaledVector(forward, 0.012 * abs(sweep))
  for (const i of vertices) {
    local.fromArray(p, i).sub(root)
    const x = local.dot(across) / scale,
      y = local.dot(up) / scale,
      z = local.dot(forward) / scale
    const weight = flex * scale * smooth((0.074 - abs(x)) / 0.024) * smooth((0.075 - abs(y)) / 0.017)
    const upper = bell((x + 0.022 * sweep) / 0.029) * bell((y + 0.005) / 0.032) * smooth((z - 0.059) / 0.029)
    const lower = bell((x + 0.018 * sweep) / 0.025) * bell((y + 0.033) / 0.022) * smooth((z - 0.043) / 0.022)
    local
      .add(root)
      .addScaledVector(shift, weight * upper)
      .addScaledVector(roll, weight * lower)
      .toArray(p, i)
  }
  const move = (i: number, d: number) => {
    p[i] += tree.nx * d
    p[i + 1] += tree.ny * d
    p[i + 2] += tree.nz * d
  }
  const pressure = (x: number, y: number, z: number, gap: number) => {
    if (!tree.closest(x, y, z, 0.012, null)) return 0
    return flex * Math.max(0, gap - tree.nx * tree.dx - tree.ny * tree.dy - tree.nz * tree.dz)
  }
  for (let k = 0; k < 5; k++) {
    for (const i of vertices) {
      const d = pressure(p[i], p[i + 1], p[i + 2], 0.0037)
      if (d) move(i, d)
    }
    for (let j = 0; j < faces.length; j += 3) {
      const a = faces[j],
        b = faces[j + 1],
        c = faces[j + 2]
      const d = pressure(
        (p[a] + p[b] + p[c]) / 3,
        (p[a + 1] + p[b + 1] + p[c + 1]) / 3,
        (p[a + 2] + p[b + 2] + p[c + 2]) / 3,
        0.0022,
      )
      if (d) {
        move(a, d)
        move(b, d)
        move(c, d)
      }
    }
  }
  for (let j = 0; j <= fork; j++) {
    const i = j * (columns + 1) * 3
    p.copyWithin(i + 3 * mirror, i, i + 3)
  }
}

// These pieces share a shader. Select the finish per draw so wearing the
// shorts only compiles the cloth and lighting code once per set of defines.
const piece = {whole: 0, pockets: 0, waistband: 0, legs: 1, seams: 2, stitch: 3, fringe: 4} as const
const wash = /* glsl */ `
uniform int g_cutoffPiece;
bool cutoffDenim(){
  // Thread keeps the standard weave even if the artist chooses denim.
  return g_kind==FAB_DENIM&&g_cutoffPiece!=${piece.stitch}&&g_cutoffPiece!=${piece.fringe};
}
float denimNoise(vec2 p) {
  vec2 q=floor(p), w=smoothstep(vec2(0.),vec2(1.),fract(p));
  return mix(mix(clothRandom(q),clothRandom(q+vec2(1.,0.)),w.x),
    mix(clothRandom(q+vec2(0.,1.)),clothRandom(q+vec2(1.)),w.x),w.y)-.5;
}
// Overdye wears off the raised twill first. Resolve the diagonal wale
// separately from each individual yarn so neither shimmers at distance.
void denimWash(inout vec3 dye,inout vec2 relief,inout float rough,vec2 yarn,float amplitude,vec3 N){
  vec2 p=vFabricUV*1000.;
  float grain=denimNoise(p*1.27)*clothResolved(.31*p);
  float salt=denimNoise(p*.32);
  float warp=denimNoise(p*vec2(.71,.094))*clothResolved(.19*p);
  float mottling=denimNoise(.062*p);
  float loss=.52*mottling+.55*warp+.53*salt+1.18*grain;
  float wear=1.;
  if(g_cutoffPiece==${piece.seams}){
    // Abraded outer bead and darker channel alongside the topstitch.
    float bead=exp(-pow(abs((p.y-2.73-1.12*salt)*.83),2.));
    wear=.96+max(.16,2.29+3.06*grain+1.56*salt+1.15*mottling)*bead+.45*salt+.24*mottling;
  }
  if(g_cutoffPiece==${piece.legs}){
    // High spots on the bent cloth abrade faster. Measure convexity
    // in object scale, independent of the direction of the key light.
    vec3 dx=-dFdx(vViewPosition),dy=-dFdy(vViewPosition);
    float bend=(dot(dFdx(N),dx)+dot(dFdy(N),dy))/max(1e-11,dot(dx,dx)+dot(dy,dy));
    float u=abs(mod(p.x+500.,1000.)-500.)/236.,v=p.y/210.;
    float rubbed=smoothstep(9.,61.,bend)*max(.02,.59+.86*mottling+.81*salt+1.04*grain);
    rubbed*=1.-.68*smoothstep(.61,.906,u);
    wear+=rubbed;
    if(!g_roughnessMapSet)rough-=.085*rubbed;
    float side=1.-smoothstep(.006,.057,1.-u);
    float lip=smoothstep(.959,1.,v);
    wear+=side*(.82+.76*grain+.61*salt)+lip*(1.46+salt+grain);
    if(abs(p.x)<250.){
      float fly=u-.048;
      float fade=exp(-fly*fly*920.)*(1.-smoothstep(.31,.58,v));
      wear+=fade*max(.03,1.45+2.8*warp+1.72*salt);
      wear+=1.07*exp(-pow(abs(u-.44)*3.,2.)-pow(abs(v-.52)*3.4,2.));
      bool right=p.x>0.;
      float y=v+.011*salt+.008*grain+.005*sin(u*39.);
      vec2 low=vec2((u-(right?.675:.7))/(right?.119:.126),(y-.83)/.052);
      vec2 high=vec2((u-.629)/.072,(y-(right?.56:.533)+(right?.11:.35)*(u-.613))/.042);
      float scar=min(pow(abs(low.x),5.)+low.y*low.y,pow(abs(high.x),4.)+high.y*high.y)+salt*.53+grain*.84;
      float fringe=1.-smoothstep(.62,2.43,scar);
      float channel=1.-smoothstep(.36,.95,scar);
      float lint=1.73+2.04*grain+.82*warp+.91*salt;
      wear*=mix(1.,(.78+lint*lint)*mix(1.,.19,channel),fringe);
    }else wear*=.99;
  }
  dye*=max(.13,1.+loss)*max(.09,wear);
  float amount=1.;
  #ifdef CLOTH_SWATCH
    if(g_swatchSet)amount=.76;
  #endif
  // Three dyed warps pass over each pick of lighter weft. Vary the
  // yarn tension slightly between courses, retaining the 3:1 repeat.
  vec2 thread=yarn*vec2(1.29,.91)+vec2(.51*salt+.56*mottling,.27*warp+.18*salt);
  vec2 a=thread*6.2831853;
  vec2 visible=1.-smoothstep(vec2(.21),vec2(.76),fwidth(thread));
  float diagonal=.25*(a.x+a.y);
  float wale=clothResolved(vec2(0.,.25*(thread.x+thread.y)));
  float trough=cos(diagonal)*wale;
  float pick=.5+.5*trough;
  float cotton=pick*pick*pick;
  vec2 bead=cos(a)*visible;
  float reliefY=mix(bead.x,bead.y,cotton);
  float shade=.39*reliefY+.22*trough+.66*(cotton-.31)*wale;
  dye*=max(.18,1.+shade*g_weaveContrast*6.4*amount);
  if(!g_normalMapSet&&!g_weaveNormalMapSet){
    vec2 slope=sin(a)*visible*vec2(1.-cotton,cotton);
    relief+=amount*amplitude*(.53*slope+.22*sin(diagonal)*wale+vec2(.48*grain,.36*warp));
  }
  if(!g_roughnessMapSet)rough+=.092*grain+.059*trough-.034*reliefY;
}
`
export function finish(material: MeshStandardMaterial, region: string): void {
  if (!Object.hasOwn(piece, region)) return
  const compile = material.onBeforeCompile,
    cache = material.customProgramCacheKey
  material.customProgramCacheKey = () => cache.call(material) + '-cutoff-textiles'
  material.onBeforeCompile = (shader, renderer) => {
    compile.call(material, shader, renderer)
    shader.uniforms.g_cutoffPiece = {value: piece[region as keyof typeof piece]}
    shader.fragmentShader = shader.fragmentShader
      .replace('float clothPattern(vec2 uv){', wash + '$&\n  if(cutoffDenim())return 0.;')
      .replace(
        'normal=clothUnit(yarnBasis*vec3(slope*g_normalStrength,1.));',
        'if(cutoffDenim())denimWash(diffuseColor.rgb,slope,roughnessFactor,yarnUV,relieved,normal);\n$&',
      )
      .replace(
        '#include <lights_physical_fragment>',
        `
        if(g_cutoffPiece==${piece.stitch}){
          float needle=vFabricUV.x*254.;
          float arc=cos(6.283185*needle+.38*sin(needle*.82));
          float dash=.13+.83*smoothstep(-.85,-.07,arc)+.18*max(0.,arc);
          diffuseColor.rgb*=mix(.72,dash,clothResolved(vec2(needle,0.)));
        }else if(g_cutoffPiece==${piece.fringe}&&vFabricUV.x>.2){
          diffuseColor.rgb*=.18+2.2*smoothstep(.06,.61,1.-abs(vFabricUV.y*1000.-1.));
        }
        $&`,
      )
  }
}
