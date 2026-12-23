// A plain pullover hoodie: smooth fleece that hangs straight to the hips, ribbed cuffs and hem, a pouch
// pocket, a hood that lies on the back and two cords.
import {Vector3} from 'three'
import type {MeshStandardMaterial} from 'three'
import type {NightBody, NightBuilder, NightFrame, NightItem} from '../../types/night-outerwear.ts'
import {bodyColliders} from '../cloth-contact.ts'
import {finishShell, shellClearance, shellPose, trace, type ClothPoint} from '../shell.ts'
import {ribbed} from './rib-finish.ts'
import {bell, mix, smooth, topBlock, topFolds, topSettings, topStart} from './top-shell.ts'

const {PI, abs, max, min, sin, sign: signOf} = Math
const fleece = {
  fabric: 'woven',
  color: '#565a5c',
  material: {roughness: 0.95, weaveContrast: 0.03, weaveNormalStrength: 0.1},
}
const start = topStart({
  chestEase: 96,
  waistEase: 104,
  hipEase: 34,
  sleeveEase: 80,
  wrist: 182,
  sleeve: 104,
  neckWidth: 150,
  neckDrop: 12,
})
export const regions = {
  whole: {...fleece, name: 'Whole', fit: start},
  ribbing: {...fleece, name: 'Cuffs and hem'},
  hood: {...fleece, name: 'Hood'},
  pocket: {...fleece, name: 'Pocket'},
  stitches: {...fleece, name: 'Seams', color: '#4c5052'},
  cord: {...fleece, name: 'Drawstrings'},
  tips: {
    fabric: 'woven',
    color: '#1d1d1f',
    name: 'Tips of the cords',
    material: {roughness: 0.4, weaveContrast: 0, weaveNormalStrength: 0},
  },
}
export const keeps = ['tips']
export {topRanges as ranges} from './top-shell.ts'
export const recut = true
export const clearance = shellClearance

// The hood across its fold, from the edge of the opening over the rim and down to the seam, in mm away
// from the neck and above its seam: at the front, over the shoulder and behind.
const folds: readonly (readonly (readonly [number, number])[])[] = [
  [
    [2, -8],
    [2, -2],
    [3, 3],
    [6, 6],
    [11, 5],
    [14, 0],
    [15, -7],
    [13, -14],
    [8, -18],
    [1, -15],
  ],
  [
    [6, -4],
    [7, 18],
    [10, 34],
    [17, 41],
    [28, 35],
    [39, 17],
    [44, -4],
    [38, -20],
    [24, -26],
    [8, -22],
  ],
  [
    [12, -20],
    [14, 22],
    [22, 43],
    [38, 50],
    [56, 41],
    [69, 14],
    [74, -34],
    [66, -92],
    [42, -132],
    [12, -128],
  ],
]

export function cut(b: NightBuilder, body: NightBody, frame: NightFrame, item: NightItem): void {
  const fit = topSettings(item.regions.whole.fit, start)
  const block = topBlock(body, frame, b.waist, fit, {
    drop: 214,
    hang: 0.035,
    tent: 0.62,
    shoulder: 14,
    gather: 0.22,
    gap: 5.5,
    over: 11,
    bands: {hem: 56, cuff: 60, lift: 1.4},
  })
  const {sheet, s, bands, back, sleeve, left, hem, pit, flat} = block,
    {trim} = sheet
  sheet.fold(topFolds(block, {sleeve: 1.7, body: 1.1, cuff: 1.9}))
  const charts = [block.chart(false), block.chart(true)]
  sheet.sew(b, face => {
    const side = sheet.sides[face],
      behind = side & back ? 1 : 0
    const edge = !(side & bands.hem) || !(side & bands.cuff)
    return {
      region: edge ? 'ribbing' : 'whole',
      key: (side & left ? 'l' : 'r') + (behind ? 'b' : 'f') + (side & sleeve ? 's' : 't'),
      chart: charts[behind],
    }
  })
  const line = block.neckLine(96)
  const necks = new Set(line.map(({anchor}) => anchor.nodes[0]))
  for (const loop of sheet.loops()) if (!loop.some(i => necks.has(i))) trim.turn(b, 'ribbing', loop, 3, 8)

  // A flat seam is pressed open and stitched on both sides.
  const thread = {length: 2.6, gap: 0.7, width: 0.8, lift: 0.35}
  const seam = [
    [-1.4, 0, 0.45],
    [-0.6, 0.7, 0.05],
    [0.6, 0.7, 0.05],
    [1.4, 0, 0.45],
  ] as const
  for (const side of [1, -1])
    trim.ribbon(
      b,
      'whole',
      trace(90, t => block.armhole(side, t)),
      seam,
    )

  // The pouch: straight beside the hem, then slanted in to the top so that a hand can go in.
  const foot = hem(0) + 57 * s,
    height = 172 * s,
    broad = 132 * s,
    narrow = 82 * s,
    corner = 0.26
  const half = (v: number) => (v < corner ? broad : mix(broad, narrow, smooth((v - corner) / (1 - corner)) ** 0.85))
  const place = (x: number, y: number) =>
    flat(false, x, y) ?? flat(false, x + 0.7, y + 0.6) ?? flat(false, x - 0.7, y - 0.6)
  const middle = place(0, foot + height / 2)
  if (middle) {
    trim.patch(
      b,
      'pocket',
      30,
      24,
      (u, v, i, j) => {
        const x = (2 * u - 1) * half(v),
          y = foot + v * height
        const side = i === 0 || i === 30,
          rim = side || j === 24
        return {
          at: place(x, y) ?? middle,
          lift: j === 0 ? 0.4 : rim ? 0 : 2.6 + (i === 1 || i === 29 ? 0.8 : 0),
          shade: rim ? 0.4 : i === 1 || i === 29 ? 0.05 : 0,
          uv: [x * 0.001, y * 0.001],
        }
      },
      true,
    )
    const over = (q: ClothPoint) => ({...q, p: q.p.clone().addScaledVector(q.normal, 0.003)})
    for (const side of [-1, 1])
      for (const inset of [7, 13])
        trim.stitch(
          b,
          'stitches',
          trace(60, t => place(side * (half(t) - inset * s), foot + t * height)).map(over),
          thread,
        )
    for (const inset of [5, 11])
      trim.stitch(
        b,
        'stitches',
        trace(50, t => place((2 * t - 1) * (narrow - 4), foot + height - inset * s)).map(over),
        thread,
      )
  }

  // The hood lies open around the neck, and its bag rests on the back.
  const {tree} = bodyColliders(body as Parameters<typeof bodyColliders>[0], frame)[0]
  const axis = new Vector3().fromArray(frame.joints, 3 * body.jointNames.indexOf('neck_01'))
  const last = line.length - 1,
    far = [0]
  for (let i = 1; i <= last; i++) far.push(far[i - 1] + line[i].p.distanceTo(line[i - 1].p))
  const outward = line.map(({p}) => new Vector3(p.x, 0, p.z - axis.z + 0.012).normalize())
  const smoothed = outward.map((_, i) => {
    const sum = new Vector3()
    for (let k = -6; k <= 6; k++) sum.add(outward[max(0, min(last, i + k))])
    return sum.normalize()
  })
  const clear = (p: Vector3, space: number) => {
    for (let k = 0; k < 2; k++) {
      if (!tree.closest(p.x, p.y, p.z, 0.05, null)) return p
      const short = space * 0.001 - (tree.dx * tree.nx + tree.dy * tree.ny + tree.dz * tree.nz)
      if (short > 0) p.set(p.x + tree.nx * short, p.y + tree.ny * short, p.z + tree.nz * short)
    }
    return p
  }
  const rows = 40
  const points = Array.from({length: rows + 1}, (_, j) =>
    line.map(({p}, i) => {
      // 0 at the front, 1 over the shoulder, 2 behind.
      const turn = far[i] / far[last],
        way = 2 * (1 - abs(2 * turn - 1)) ** 0.92,
        k = min(1, Math.floor(way)),
        f = smooth(way - k)
      const at = (j / rows) * (folds[0].length - 1),
        n = min(folds[0].length - 2, Math.floor(at)),
        t = at - n
      const read = (c: 0 | 1) => {
        const value = (m: number) => mix(folds[k][m][c], folds[k + 1][m][c], f)
        const [a, d] = [value(n), value(n + 1)],
          before = value(max(0, n - 1)),
          after = value(min(folds[0].length - 1, n + 2))
        // Catmull-Rom through the drawn points.
        return (
          0.5 *
          (2 * a +
            (d - before) * t +
            (2 * before - 5 * a + 4 * d - after) * t * t +
            (3 * a - before - 3 * d + after) * t ** 3)
        )
      }
      const slack = 3 * sin(9 * turn * PI + 2) * smooth(way - 0.6) * bell((j / rows - 0.6) / 0.3)
      const out = (read(0) + slack) * s,
        up = read(1) * s
      const q = p.clone().addScaledVector(smoothed[i], 0.001 * out)
      q.y += 0.001 * up
      // The two halves cross at the throat.
      if (way < 0.3) q.x += 0.001 * signOf(0.5 - turn) * 11 * (1 - way / 0.3) * s
      return clear(q, j > rows * 0.45 ? 13 : 5)
    }),
  )
  for (const row of points)
    for (let pass = 0; pass < 12; pass++) {
      const before = row.map(q => q.clone())
      for (let i = 1; i < last; i++)
        row[i]
          .multiplyScalar(0.5)
          .addScaledVector(before[i - 1], 0.25)
          .addScaledVector(before[i + 1], 0.25)
    }
  // Held by a stretch of the neckline rather than one small face, the hood keeps its shape in a pose.
  const hold = line.map((q, i) => {
    const node = (k: number) => line[max(0, min(last, k))].anchor.nodes[0]
    return {...q, anchor: {nodes: [node(i - 8), node(i + 8), node(i)], weights: [1 / 3, 1 / 3, 1 / 3]} as const}
  })
  trim.patch(
    b,
    'hood',
    last,
    rows,
    (_u, _v, i, j) => ({
      at: hold[i],
      lift: 0,
      aside: points[j][i].clone().sub(line[i].p),
      shade: j < 6 ? 0.55 - 0.09 * j : j > rows - 7 ? 0.09 * (j - rows + 7) : 0,
    }),
    true,
  )
  const along = (i: number, from: number, to: number, count: number): ClothPoint[] =>
    Array.from({length: count + 1}, (_, k) => {
      const j = min(rows, Math.round(mix(from, to, k / count))),
        up = points[max(0, j - 1)][i],
        down = points[min(rows, j + 1)][i]
      const normal = down
        .clone()
        .sub(up)
        .cross(points[j][min(last, i + 1)].clone().sub(points[j][max(0, i - 1)]))
        .normalize()
      if (normal.dot(smoothed[i]) < 0 && normal.y < 0) normal.negate()
      return {...hold[i], p: points[j][i].clone(), normal}
    })
  // The seam that joins the halves of the hood behind.
  trim.ribbon(b, 'hood', along(Math.round(last / 2), 12, 35, 23), seam)

  // The cords leave the hood beside the throat and hang on the chest, one a little lower.
  for (const side of [-1, 1]) {
    const from = pit - fit.neckDrop * s + 4 * s,
      long = (side > 0 ? 158 : 150) * s
    const run = trace(60, t => place(side * (25 + 5 * sin(1.4 * t * PI) * t) * s, from - t * long))
    const cord = [0, 1, 2, 3, 4, 5, 6].map(k => {
      const a = PI * (1 - k / 6)
      return [3 * Math.cos(a), 0.6 + 4.6 * sin(a), k === 0 || k === 6 ? 0.5 : 0] as const
    })
    trim.ribbon(b, 'cord', run.slice(0, 56), cord)
    trim.ribbon(b, 'tips', run.slice(54), cord)
  }
  finishShell(sheet, frame, item)
}
export const pose = shellPose(cut, 0.0045)

export function finish(material: MeshStandardMaterial, region: string): void {
  if (region === 'ribbing') ribbed(material, 0.0042, 0.16)
}
