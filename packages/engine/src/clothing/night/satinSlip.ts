// A bias-cut slip dress in satin: one piece from a draped neckline over bust and hips to the middle of the
// calf, on two thin straps. Nothing is gathered: the cloth clings above and falls in fine folds from the hip.
import {Vector3} from 'three'
import type {NightBody, NightBuilder, NightFrame, NightItem} from '../../types/night-outerwear.ts'
import {finishShell, majorIndex, shell, shellClearance, shellPose, type ShellNode} from '../shell.ts'
import {bell, crease, mix, smooth} from '../sand-finish.ts'
import {skirtRanges} from './skirt-shell.ts'
import {bodySlices, topRanges} from './top-shell.ts'
import {measureTrousers, profile, reach} from './trouser-block.ts'

const {PI, abs, atan2, cos, exp, hypot, max, min, round, sin} = Math
const satin = {
  fabric: 'satin',
  color: '#5b6f62',
  material: {roughness: 0.47, weaveContrast: 0.02, weaveNormalStrength: 0.1},
}
type SlipFit = Record<'length' | 'chestEase' | 'waistEase' | 'hipEase' | 'flare' | 'neckDrop', number>
const start: SlipFit = {length: 100, chestEase: 14, waistEase: 54, hipEase: 24, flare: 6, neckDrop: 40}
/** At `length` 100 the hem lies at the middle of the calf. */
export const ranges: Readonly<Record<keyof SlipFit, readonly [number, number, number]>> = {
  length: [40, 130, 100],
  chestEase: topRanges.chestEase,
  waistEase: topRanges.waistEase,
  hipEase: skirtRanges.hipEase,
  flare: skirtRanges.flare,
  neckDrop: topRanges.neckDrop,
}
export const regions = {
  whole: {...satin, name: 'Whole', fit: start},
  straps: {...satin, name: 'Straps'},
}
export const recut = true
export const clearance = shellClearance

function settings(input: Readonly<Record<string, unknown>>): SlipFit {
  const out = {...start}
  for (const key of Object.keys(ranges) as (keyof SlipFit)[]) {
    const value = input[key],
      [low, high] = ranges[key]
    if (typeof value === 'number' && Number.isFinite(value)) out[key] = max(low, min(high, value))
  }
  return out
}

/** The skin a dress lies on, for the bones its cloth follows. */
function skinUnder(body: NightBody, frame: NightFrame, top: number, low: number) {
  const {nodes, trim} = shell(body, frame, p => min(top - p.y * 1000, p.y * 1000 - low) * 0.001, 0)
  const step = 0.03,
    bins = new Map<number, ShellNode[]>()
  for (const node of nodes) {
    if (node.limb.startsWith('arm')) continue
    const k = Math.floor(node.p.y / step),
      list = bins.get(k)
    if (list) list.push(node)
    else bins.set(k, [node])
  }
  const nearest = (p: Vector3): ShellNode => {
    let best = nodes[0],
      least = Infinity
    const k = Math.floor(p.y / step)
    for (let i = k - 1; i <= k + 1; i++)
      for (const node of bins.get(i) ?? []) {
        const d = node.p.distanceToSquared(p)
        if (d < least) [best, least] = [node, d]
      }
    return best
  }
  return {nearest, trim}
}

export function cut(b: NightBuilder, body: NightBody, frame: NightFrame, item: NightItem): void {
  const fit = settings(item.regions.whole.fit)
  const joint = (name: string) =>
    new Vector3().fromArray(frame.joints, 3 * body.jointNames.indexOf(name)).multiplyScalar(1000)
  const waist = b.waist * 1000,
    neck = joint('neck_01'),
    shoulder = joint('upperarm_l'),
    s = (neck.y - waist) / 345,
    m = measureTrousers(body, frame),
    trunk = bodySlices(body, frame),
    cz = trunk(waist + 150 * s).cy

  // Outline. The straps leave the front above the middle of each breast.
  const top = shoulder.y - 40 * s,
    peak = shoulder.y - 62 * s,
    dip = peak - (18 + 0.62 * fit.neckDrop) * s,
    side = shoulder.y - 132 * s,
    behind = shoulder.y - 142 * s,
    wide = 84 * s
  const calf = mix(m.knee, m.ankle, 0.42),
    hem = top - ((top - calf) * fit.length) / 100,
    hips = m.hip - 6 * s
  const room = (y: number) =>
    y > waist
      ? mix(fit.waistEase, fit.chestEase, smooth((y - waist) / (shoulder.y - 150 * s - waist)))
      : mix(fit.waistEase, fit.hipEase, smooth((waist - y) / (waist - hips)))
  const step = 10,
    slope = 0.008 + 0.0022 * fit.flare
  const taut = profile(
    Math.ceil((top - hem) / step) + 3,
    step,
    48,
    (h, a) => reach(trunk(max(m.ankle, top - h)).hull, 0, cz, sin(a), cos(a)) + 3.8 + room(top - h) / (2 * PI),
    // Close over the ribs and the waist. From the hips down nothing draws the cloth in again.
    (a, h) => mix(-slope, mix(0.13, 0.36, bell((a - PI / 2) / 0.5)), smooth((top - h - hips + 10 * s) / (90 * s))),
  )
  // Rounded across, where the taut line turns from one breast to the other.
  const drafted = (h: number, a: number) =>
    [-3, -2, -1, 0, 1, 2, 3].reduce((sum, k) => sum + taut(h, PI - abs(PI - abs(a + 0.075 * k))) / 7, 1)
  const strapAt = (() => {
    let a = 0.7
    for (let i = 0; i < 12; i++) a = Math.asin(min(0.95, wide / drafted(top - peak, a)))
    return a
  })()
  const edge = (a: number) => {
    if (a < strapAt) return mix(dip, peak, (a / strapAt) ** 2)
    if (a < PI / 2) return mix(side, peak, ((PI / 2 - a) / (PI / 2 - strapAt)) ** 1.7)
    return mix(side, behind, smooth((a - PI / 2) / (PI / 2)))
  }
  /** How deep below the neckline a point hangs, along swags that all start at the straps. */
  const swag = (x: number, y: number) => {
    const t = min(0.96, (x / wide) ** 2)
    return {t, depth: (mix(dip, peak, t) - y) / (1 - t)}
  }
  const falls = (y: number) => smooth((hips + 30 * s - y) / (420 * s))
  const folds = (signed: number, y: number, r: number) => {
    const a = abs(signed),
      x = r * sin(a)
    let lift = 0
    if (a < PI / 2) {
      const {t, depth} = swag(x, y),
        d = depth / s,
        own = smooth(1 - t) * smooth((190 - d) / 90)
      // The neckline is cut longer than the chest is wide, so it sinks into soft swags.
      lift +=
        own *
        (8 * exp(-max(0, d) / 24) +
          7 * crease((d - 34 - 4 * sin(signed * 2 + 1)) / 12) +
          5.4 * crease((d - 76 + 7 * sin(signed * 2.4)) / 16) +
          3 * crease((d - 124 - 9 * sin(signed * 2)) / 20))
    }
    // On the bias the cloth turns as it falls, and no fold is like the next.
    const down = (hips - y) / s,
      turn = signed + 0.00042 * down,
      low = falls(y)
    const wave =
      0.62 * cos(7 * turn + 0.7 * sin(2 * turn + 0.4)) +
      0.42 * cos(11 * turn + 1.3 + 0.8 * sin(3 * turn)) +
      0.2 * cos(19 * turn + 0.6 * sin(4 * turn + 1))
    lift += (8 + 0.11 * fit.flare + 0.02 * fit.hipEase) * low * (1.9 * exp(1.1 * (wave - 1)) + 0.7 * wave)
    // Fine pulls from the side of the waist down over the belly and the seat.
    const h = (y - waist) / s,
      out = bell((a - 1.25) / 0.62) * smooth((120 - abs(h + 40)) / 70)
    lift +=
      out *
      (0.8 * crease((h - 12 + 34 * (a - 1.25)) / 14) +
        1.2 * crease((h + 30 + 46 * (a - 1.25)) / 16) +
        1.3 * crease((h + 76 + 60 * (a - 1.25)) / 18))
    return lift
  }

  const sheet = shell(body, frame, () => -1, 0),
    under = skinUnder(body, frame, neck.y + 70 * s, m.knee)
  const cols = 216,
    rows = max(24, round((top - hem) / 11))
  const place = new Map<ShellNode, [number, number]>(),
    turnAt = (i: number) => (2 * PI * i) / cols - PI
  const wideAt = [0]
  for (let i = 1; i <= cols; i++)
    wideAt.push(wideAt[i - 1] + (drafted(top - hips, min(PI, abs(turnAt(i)))) * 2 * PI) / cols)
  const grid = sheet.weave(cols, rows, (u, v) => {
    const signed = turnAt(round(u * cols)),
      a = min(PI, abs(signed)),
      y = mix(edge(a), hem, v)
    const base = drafted(top - y, a),
      r = base
    const p = new Vector3(sin(signed) * r, y, cz + cos(signed) * r).multiplyScalar(0.001)
    // Below the hips it hangs from them, and only a raised thigh moves it.
    const down = hips - y,
      front = smooth((cos(a) + 0.5) / 1.2),
      thigh = mix(0.5 * smooth(down / (360 * s)), 0.74 * smooth((down + 80 * s) / (380 * s)), front),
      left = smooth((p.x * 1000 + 75) / 150)
    return {
      p,
      out: new Vector3(sin(signed), 0, cos(signed)),
      limb: 'trunk',
      joined: {weights: under.nearest(p).weights, share: 1 - smooth((down + 60 * s) / (110 * s))},
      weights: {pelvis: 1 - thigh, thigh_l: thigh * left, thigh_r: thigh * (1 - left)},
    }
  })
  for (const row of grid)
    for (let i = 0; i < cols; i++) place.set(sheet.nodes[row[i]], [wideAt[i] * 0.001, sheet.nodes[row[i]].p.y])
  const dress = sheet.faces.length / 3
  // Neighbours on the cloth can lie nearest to skin that moves with different bones: even that out.
  let held = grid.map(row => row.slice(0, cols).map(id => sheet.nodes[id].weights))
  for (let pass = 0; pass < 30; pass++)
    held = held.map((row, j) =>
      row.map((own, i) => {
        const above = held[max(0, j - 1)][i],
          below = held[min(rows, j + 1)][i],
          left = row[(i + cols - 1) % cols],
          right = row[(i + 1) % cols]
        return own.map((w, k) => (2 * w + above[k] + below[k] + left[k] + right[k]) / 6)
      }),
    )
  // A point follows four bones. Let the others fade out before they drop out, or the cloth would step there.
  for (const [j, row] of held.entries())
    for (const [i, w] of row.entries()) {
      const least = [...w].sort((a, b) => b - a)[4],
        kept = w.map(value => max(0, value - least)),
        sum = kept.reduce((a, b) => a + b, 0)
      sheet.nodes[grid[j][i]].weights.set(kept.map(value => value / sum))
    }
  // Bias satin spans what lies under it: smooth first, then fold.
  sheet.normals()
  sheet.relax(16, {hold: 0.3, gap: () => 0.0036})
  const lifts = new Map<ShellNode, number>()
  for (const [j, row] of grid.entries())
    for (let i = 0; i < cols; i++) {
      const signed = turnAt(i),
        a = min(PI, abs(signed)),
        y = mix(edge(a), hem, j / rows)
      lifts.set(sheet.nodes[row[i]], folds(signed, y, drafted(top - y, a)))
    }
  sheet.fold(node => lifts.get(node) ?? 0)

  // Straps: drawn tight over the shoulder, from the peak in front to the edge behind.
  const strapRows = 48
  for (const sign of [1, -1]) {
    const pivot = shoulder.y - 120 * s
    const at = (t: number): [number, number] => {
      // The line of the cloth at both ends, and the skin between them.
      const x = mix(wide, 62 * s, smooth(t * 1.3))
      const ends = [strapAt, PI - Math.asin(min(0.9, (62 * s) / drafted(top - behind, PI - 0.5)))].map(a => {
        const y = edge(a) - 5 * s
        return [y, cz + cos(a) * (drafted(top - y, a) - 0.5)]
      })
      const angles = ends.map(([y, z]) => atan2(z - cz, y - pivot))
      const angle = mix(angles[0], angles[1], t),
        hit = under.trim.cast(
          new Vector3(sign * x, pivot, cz).multiplyScalar(0.001),
          new Vector3(0, cos(angle), sin(angle)),
        )
      const [y, z] = t === 0 ? ends[0] : t === 1 ? ends[1] : [0, 0]
      if (y) return [y, z]
      return hit ? [hit.p.y * 1000, hit.p.z * 1000] : [NaN, NaN]
    }
    const points = Array.from({length: strapRows + 1}, (_, i) => at(i / strapRows)).filter(([y]) => y === y)
    // Taut between the points where it touches, seen from the side.
    const line: [number, number][] = []
    for (const q of points) {
      while (line.length > 1) {
        const [c, d] = line.slice(-2)
        if ((d[1] - c[1]) * (q[0] - c[0]) - (d[0] - c[0]) * (q[1] - c[1]) > 0) break
        line.pop()
      }
      line.push(q)
    }
    const far = [0]
    for (let i = 1; i < line.length; i++)
      far.push(far[i - 1] + hypot(line[i][0] - line[i - 1][0], line[i][1] - line[i - 1][1]))
    const total = far[far.length - 1]
    const along = (t: number) => {
      const d = max(0, min(1, t)) * total
      let k = 0
      while (k < line.length - 2 && far[k + 1] < d) k++
      const f = (d - far[k]) / max(1e-6, far[k + 1] - far[k])
      return new Vector3(
        sign * mix(wide, 62 * s, smooth(t * 1.3)),
        mix(line[k][0], line[k + 1][0], f),
        mix(line[k][1], line[k + 1][1], f),
      )
    }
    const across = [
      [-4, 2],
      [-3.2, 3.1],
      [0, 3.4],
      [3.2, 3.1],
      [4, 2],
      [0, 1.7],
    ]
    sheet.weave(across.length, strapRows, (u, v) => {
      const q = along(v),
        run = along(v + 0.03)
          .sub(along(v - 0.03))
          .normalize(),
        skin = under.nearest(q.clone().multiplyScalar(0.001)),
        held = skin.weights.slice(),
        out = skin.normal.clone().addScaledVector(run, -skin.normal.dot(run)).normalize(),
        aside = new Vector3().crossVectors(out, run).multiplyScalar(sign),
        [x, h] = across[round(u * across.length) % across.length]
      // A lowered arm slides under the strap instead of taking it along.
      const [arm, clavicle] = ['upperarm', 'clavicle'].map(name => majorIndex(name + (sign > 0 ? '_l' : '_r')))
      held[clavicle] += held[arm]
      held[arm] = 0
      const p = q
        .addScaledVector(aside, x * sign)
        .addScaledVector(out, h)
        .multiplyScalar(0.001)
      return {p, out, limb: sign > 0 ? 'arm_l' : 'arm_r', joined: {weights: held, share: 1}, weights: {}}
    })
  }

  const total = wideAt[cols] * 0.001
  sheet.sew(b, face => {
    if (face >= dress) return {region: 'straps', key: 'strap', chart: ({p}) => [p.x + p.z, p.y]}
    const closing = Math.floor((face / 2) % cols) === cols - 1
    return {
      region: 'whole',
      key: closing ? 'end' : 'dress',
      chart(node) {
        const [u, v] = place.get(node)!
        return [closing && u < total / 2 ? u + total : u, v]
      },
    }
  })
  for (const loop of sheet.loops()) sheet.trim.turn(b, 'whole', loop, 1, 6)
  finishShell(sheet, frame, item)
}
export const pose = shellPose(cut, 0.0024)
