// A button-up shirt: stand and fall collar, front bands, yoke, barrel cuffs and a curved tail. It is cut
// closed to tuck in, or open to wear over something else.
import {Vector3} from 'three'
import type {NightBody, NightBuilder, NightFrame, NightItem} from '../../types/night-outerwear.ts'
import {bodyColliders} from '../cloth-contact.ts'
import {finishShell, trace, type ClothPoint} from '../shell.ts'
import {bell, mix, smooth} from '../sand-finish.ts'
import {topBlock, topFolds, topSettings, type TopDraft, type TopFit} from './top-shell.ts'

const {PI, abs, max, min} = Math

export interface ShirtCut {
  start: TopFit
  draft: TopDraft
  /** Half the gap of the open front, or null for a buttoned one. */
  gap: number | null
  folds: number
  pocket: boolean
  /** Length of the collar points and height of the fall behind, mm. */
  collar: {points: number; fall: number; stand: number}
}

export const shirtCut =
  ({start, draft, gap, folds, pocket, collar}: ShirtCut) =>
  (b: NightBuilder, body: NightBody, frame: NightFrame, item: NightItem): void => {
    const fit = topSettings(item.regions.whole.fit, start)
    const tucked = gap === null && item.regions.whole.fit.tucked !== false
    const block = topBlock(
      body,
      frame,
      b.waist,
      fit,
      gap === null
        ? tucked
          ? {...draft, drop: 165, hemRise: undefined, hang: 1.1, close: true}
          : {...draft, over: 9}
        : {...draft, open: () => gap},
    )
    const {sheet, s, back, sleeve, left, bands, hem, pit, flat, torso, arm, sleeveEnd, shoulder} = block,
      {trim} = sheet
    sheet.fold(topFolds(block, {sleeve: folds, body: folds, cuff: folds}))
    const charts = [block.chart(false), block.chart(true)]
    sheet.sew(b, face => {
      const side = sheet.sides[face],
        behind = side & back ? 1 : 0
      const cuff = bands.cuff && !(side & bands.cuff)
      return {
        region: cuff ? 'cuffs' : side & sleeve ? 'sleeves' : 'whole',
        key: (side & left ? 'l' : 'r') + (behind ? 'b' : 'f') + (side & sleeve ? 's' : 't'),
        chart: charts[behind],
      }
    })
    for (const loop of sheet.loops()) {
      const cuff = bands.cuff && abs(sheet.nodes[loop[0]].p.x * 1000) > sleeveEnd - 12
      trim.turn(b, cuff ? 'cuffs' : 'whole', loop, 1, 9)
    }

    const seam = [
      [-1.1, 0.05, 0.35],
      [-0.5, 0.55, 0.05],
      [0.6, 0.55, 0.05],
      [1, 0.05, 0.4],
    ] as const
    const thread = {length: 2.2, gap: 0.8, width: 0.55, lift: 0.3}
    // The front bands.
    const wide = 32,
      sides = gap === null ? [0] : [gap * s + wide / 2 - 1, -(gap * s + wide / 2 - 1)]
    const high = pit - fit.neckDrop * s
    // Nothing is sewn on where the waistband of the piece below covers the shirt.
    const low = tucked ? b.waist * 1000 + 26 : hem(0) + 60
    for (const x of sides) {
      // An open band follows the edge of the front.
      const side = Math.sign(x)
      const middle = Array.from({length: 151}, (_, i) => {
        const y = mix(high + 24, hem(0) + 1, i / 150)
        if (!side) return 0
        let at = abs(x) - wide / 2 - 14
        while (at < abs(x) + 60 && !flat(false, side * at, y)) at += 1
        return side * (at + wide / 2 + 0.5)
      })
      if (side) {
        // At the corner of the hem a ray meets no cloth, so the band runs on straight. Then it is drawn smooth.
        const corner = middle.findIndex((_, i) => mix(high + 24, hem(0) + 1, i / 150) < hem(0) + 14)
        for (let i = corner; i <= 150; i++) middle[i] = middle[corner - 1]
        for (let pass = 0; pass < 40; pass++)
          for (let i = 1; i < 150; i++) middle[i] = (middle[i - 1] + 2 * middle[i] + middle[i + 1]) / 4
      }
      const run = (d: number, lift = 0) =>
        trace(150, t => flat(false, middle[Math.round(t * 150)] + d, mix(high + 24, hem(0) + 1, t))).map(q => ({
          ...q,
          p: q.p.clone().addScaledVector(q.normal, 0.001 * lift),
        }))
      trim.ribbon(
        b,
        'placket',
        run(0),
        [
          [-wide / 2 - 0.4, 0, 0.55],
          [-wide / 2, 1.1, 0.1],
          [-wide / 2 + 1, 1.5, 0],
          [0, 1.6, 0],
          [wide / 2 - 1, 1.5, 0],
          [wide / 2, 1.1, 0.1],
          [wide / 2 + 0.4, 0, 0.55],
        ],
        ({p}, d) => [p.x + d * 0.001, p.y],
      )
      for (const d of [-wide / 2 + 5, wide / 2 - 5])
        trim.stitch(
          b,
          'stitches',
          run(d, 1.55).filter(({p}) => !tucked || p.y * 1000 > low - 12),
          thread,
        )
      if (gap !== null && x > 0) continue
      for (let y = high - 26 * s; y > low; y -= 84 * s) {
        const at = flat(false, middle[Math.round((150 * (high + 24 - y)) / (high + 23 - hem(0)))], y)
        if (at) trim.button(b, 'buttons', at, 5.3, {thread: 'stitches', lift: 1.5})
      }
    }
    // The yoke behind, with a box pleat below it.
    const yoke = (d: number) =>
      trace(80, t => flat(true, mix(-1, 1, t) * (shoulder.x - 14 * s), shoulder.y - 26 * s - d))
    trim.ribbon(b, 'whole', yoke(0), seam)
    trim.stitch(b, 'stitches', yoke(-3), thread)
    if (sleeve)
      for (const side of [1, -1]) {
        trim.ribbon(
          b,
          'whole',
          trace(90, t => block.armhole(side, t)),
          seam,
        )
        const end = sleeveEnd - (draft.bands?.cuff ?? 0) * s
        if (bands.cuff) {
          trim.ribbon(
            b,
            'cuffs',
            trace(80, t => arm(side, t, end + 0.6)),
            [
              [-1.4, 0, 0.6],
              [-0.6, 0.9, 0.1],
              [0.8, 0.9, 0],
              [2.4, 0.1, 0],
            ],
          )
          for (const x of [end + 5, sleeveEnd - 5])
            trim.stitch(
              b,
              'stitches',
              trace(80, t => arm(side, t, x)),
              thread,
            )
          // The slit and its button lie at the back of the wrist.
          const slit = trace(14, t => arm(side, 0.68, mix(end - 95 * s, sleeveEnd - 1, t)))
          trim.ribbon(b, 'cuffs', slit, [
            [-1, 0, 0.7],
            [-0.2, 0.9, 0.2],
            [7, 0.8, 0],
            [8, 0, 0.3],
          ])
          const at = arm(side, 0.71, mix(end, sleeveEnd, 0.5))
          if (at) trim.button(b, 'buttons', at, 5, {thread: 'stitches', lift: 1})
        }
      }
    if (!tucked)
      // Each half by itself: the thread must not run across an open front.
      for (const side of [-1, 1])
        trim.stitch(
          b,
          'stitches',
          trace(110, t => torso(side, t * PI, hem(t * PI) + 8)).filter(
            ({p, normal}) => gap === null || (normal.y > -0.9 && side * p.x * 1000 > gap * s + wide * 0.3),
          ),
          thread,
        )
    if (pocket) {
      const width = 104 * s,
        height = 122 * s,
        mid = 92 * s,
        top = shoulder.y - 92 * s
      const bottom = (x: number) => height - 15 * s * (abs(x) / (width / 2))
      // A ray can pass between two faces, so it looks beside the place too.
      const place = (x: number, y: number) =>
        flat(false, mid + x, top - y) ??
        flat(false, mid + x + 0.7, top - y - 0.5) ??
        flat(false, mid + x - 0.7, top - y + 0.5)
      trim.patch(
        b,
        'pocket',
        14,
        16,
        (u, v, i, j) => {
          const x = (u - 0.5) * width,
            rim = i === 0 || i === 14 || j === 0 || j === 16
          return {
            at: place(x, v * bottom(x)) ?? place(0, height / 2)!,
            lift: rim ? -0.2 : 1.2,
            shade: rim ? 0.5 : 0,
            uv: [(mid + x) * 0.001, (top - v * bottom(x)) * 0.001],
          }
        },
        true,
      )
      const over = (q: ClothPoint) => ({...q, p: q.p.clone().addScaledVector(q.normal, 0.0012)})
      for (const side of [-1, 1])
        trim.stitch(
          b,
          'stitches',
          trace(40, t => place(side * (width / 2 - 3), 4 + t * (bottom(width / 2) - 6))).map(over),
          thread,
        )
      trim.stitch(
        b,
        'stitches',
        trace(40, t => place((t - 0.5) * (width - 6), bottom((t - 0.5) * width) - 3)).map(over),
        thread,
      )
      trim.stitch(b, 'stitches', trace(40, t => place((t - 0.5) * (width - 6), 24)).map(over), thread)
    }

    // The collar: a stand around the neck, and the fall folded over it down to two points.
    const line = block.neckLine(84),
      tree = bodyColliders(body as Parameters<typeof bodyColliders>[0], frame)[0].tree
    const axis = new Vector3().fromArray(frame.joints, 3 * body.jointNames.indexOf('neck_01'))
    const lengths = [0]
    for (let i = 1; i < line.length; i++) lengths.push(lengths[i - 1] + line[i].p.distanceTo(line[i - 1].p) * 1000)
    const total = lengths[lengths.length - 1]
    const tangents = line.map((_, i) =>
      new Vector3().subVectors(line[min(line.length - 1, i + 1)].p, line[max(0, i - 1)].p).normalize(),
    )
    const outward = line.map(({p}, i) => {
      const o = new Vector3(p.x, 0, p.z - axis.z + 0.012)
      o.addScaledVector(tangents[i], -o.dot(tangents[i]))
      return o.setY(o.y * 0.3).normalize()
    })
    // Held by a stretch of the neckline rather than one small face of it, the collar keeps its shape in a pose.
    const hold = line.map((q, i) => {
      const at = (k: number) => line[max(0, min(line.length - 1, k))].anchor.nodes[0]
      return {...q, anchor: {nodes: [at(i - 6), at(i + 6), at(i)], weights: [1 / 3, 1 / 3, 1 / 3]} as const}
    })
    /** Keeps a point `space` mm off the skin, and draws it down to that by `rest`. */
    const clear = (p: Vector3, space: number, rest = 0) => {
      for (let k = 0; k < 2; k++) {
        if (!tree.closest(p.x, p.y, p.z, 0.05, null)) return p
        const short = space * 0.001 - (tree.dx * tree.nx + tree.dy * tree.ny + tree.dz * tree.nz)
        const by = short > 0 ? short : short * rest
        p.x += tree.nx * by
        p.y += tree.ny * by
        p.z += tree.nz * by
      }
      return p
    }
    // Rows: up the stand, over the roll, down the fall and around its edge.
    const rows = [0, 0.5, 1, 1.12, 1.3, 1.5, 1.7, 1.85, 1.96, 2, 1.97]
    const fold = (i: number, v: number, lift: number): Vector3 => {
      const end = min(lengths[i], total - lengths[i]) / s,
        side = i < line.length / 2 ? 1 : -1
      const behind = smooth(end / 150),
        stand = mix(collar.stand - 6, collar.stand, behind) * s,
        fall = mix(collar.points, collar.fall, min(1, end / 125)) * s
      const base = line[i].p.clone(),
        o = outward[i]
      const up = min(1, v),
        lean = mix(2, -3, behind)
      base.addScaledVector(o, 0.001 * (1.5 + lean * up))
      base.y += 0.001 * stand * up
      if (v <= 1) return clear(base, 4 + up)
      const d = (v - 1) * fall,
        round = min(1, (v - 1) / 0.12)
      // Down and away from the neck, the points towards the shoulders.
      const spread = mix(0.62, 0.42, behind)
      base.addScaledVector(o, 0.001 * (3.2 * round + d * spread + lift))
      base.y -= 0.001 * (d * 0.86 - 1.5 * bell((v - 1.08) / 0.07))
      base.addScaledVector(tangents[i], side * 0.001 * d * 0.85 * max(0, 1 - end / 110))
      return clear(base, 7.5 + lift + 2 * smooth((v - 1.2) / 0.3), 0.75 * smooth((v - 1.2) / 0.5))
    }
    // The points of the cloth beneath are uneven, so draw the lines around the neck smooth.
    const grid = rows.map((v, j) => line.map((_, i) => fold(i, v, j === rows.length - 1 ? -1.6 : 0)))
    for (const [j, row] of grid.entries()) {
      if (!j) continue
      for (let pass = 0; pass < 14; pass++) {
        const before = row.map(p => p.clone())
        for (let i = 1; i < row.length - 1; i++)
          row[i]
            .multiplyScalar(0.5)
            .addScaledVector(before[i - 1], 0.25)
            .addScaledVector(before[i + 1], 0.25)
      }
    }
    trim.patch(
      b,
      'collar',
      line.length - 1,
      rows.length - 1,
      (_u, _v, i, j) => {
        const last = j === rows.length - 1,
          to = grid[j][i]
        return {
          at: hold[i],
          lift: 0,
          aside: to.clone().sub(line[i].p),
          shade: j < 2 ? 0.35 : last ? 0.5 : j === 0 ? 0.5 : 0,
        }
      },
      true,
    )
    // Thread along the edge of the fall.
    const edge: ClothPoint[] = []
    for (let i = 2; i < line.length - 2; i++) {
      const normal = outward[i]
        .clone()
        .add(new Vector3(0, 0.6, 0))
        .normalize()
      edge.push({...hold[i], p: grid[7][i].clone().addScaledVector(normal, 0.0008), normal})
    }
    trim.stitch(b, 'stitches', edge, thread)
    // The check is drawn in pattern space, so a larger pattern is a smaller piece of it.
    const check = item.regions.whole.fit.check
    if (typeof check === 'number' && check !== 100) for (let i = 0; i < b.uv.length; i++) b.uv[i] *= 100 / check
    finishShell(sheet, frame, item)
  }
