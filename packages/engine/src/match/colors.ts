// Colours of a person in a picture: skin, lips, irises, brows and hair around a found face, and what is worn.
import {CHIN, FEATURES, faceLength, OTHER_SIDE, SKIN_POINTS, type Face} from './face-points.ts'
import {piecesOf, type Mask} from './mask.ts'
import type {Pixels, Rgb} from './picture.ts'

const toLinear = (v: number) => {
  const c = v / 255
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
}
const fromLinear = (v: number) => {
  const c = Math.min(1, Math.max(0, v))
  return 255 * (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055)
}
const LINEAR = Float32Array.from({length: 256}, (_, i) => toLinear(i))

export const linear = (color: Rgb): Rgb => [toLinear(color[0]), toLinear(color[1]), toLinear(color[2])]
export const hexOf = (color: Rgb): string =>
  '#' +
  color
    .map(v =>
      Math.round(Math.min(255, Math.max(0, v)))
        .toString(16)
        .padStart(2, '0'),
    )
    .join('')
export const rgbOf = (hex: string): Rgb => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16)) as Rgb

export function lab(color: Rgb): Rgb {
  const [r, g, b] = linear(color)
  const f = (t: number) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116)
  const x = f((0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.9505),
    y = f(0.2126 * r + 0.7152 * g + 0.0722 * b),
    z = f((0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.089)
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)]
}

/** The perceived difference of two colours (CIE76): 2 is just visible, 10 is clearly another colour. */
export const colorGap = (a: Rgb, b: Rgb): number => {
  const [p, q] = [lab(a), lab(b)]
  return Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2])
}

/** `color` changed in the way that turns what it looks like now into what is wanted. */
export function corrected(color: Rgb, seen: Rgb, wanted: Rgb): Rgb {
  const [c, s, w] = [linear(color), linear(seen), linear(wanted)]
  return c.map((v, i) => fromLinear(v * Math.min(4, Math.max(0.25, (w[i]! + 0.004) / (s[i]! + 0.004))))) as Rgb
}

function medianColor(samples: Rgb[]): Rgb | null {
  if (!samples.length) return null
  const mid = (c: 0 | 1 | 2) => samples.map(s => s[c]).sort((a, b) => a - b)[samples.length >> 1]!
  return [mid(0), mid(1), mid(2)]
}

export const luminance = ([r, g, b]: Rgb) => 0.2126 * r + 0.7152 * g + 0.0722 * b

/** Pixels within `radius` of a point that `keep` accepts. */
function disc(
  {width, height, data}: Pixels,
  x: number,
  y: number,
  radius: number,
  keep?: (dx: number, dy: number) => boolean,
) {
  const out: Rgb[] = []
  for (let py = Math.floor(y - radius); py <= y + radius; py++)
    for (let px = Math.floor(x - radius); px <= x + radius; px++) {
      if (px < 0 || py < 0 || px >= width || py >= height) continue
      const [dx, dy] = [px + 0.5 - x, py + 0.5 - y]
      if (dx * dx + dy * dy > radius * radius || keep?.(dx, dy) === false) continue
      const i = 4 * (py * width + px)
      if ((data[i + 3] ?? 255) < 200) continue
      out.push([data[i]!, data[i + 1]!, data[i + 2]!])
    }
  return out
}

export interface FaceColors {
  readonly skin: Rgb
  readonly lips: Rgb | null
  readonly eyes: Rgb | null
  readonly brows: Rgb | null
}

/** Iris rings: the finder's centre and four points on the rim of each eye. */
const IRISES = [
  [468, 469, 470, 471, 472],
  [473, 474, 475, 476, 477],
] as const
const CHEEKS = [50, 280, 205, 425, 101, 330]

export function faceColors(pixels: Pixels, face: Face): FaceColors | null {
  const size = faceLength(face),
    point = (i: number) => face.points[i]!
  const around = (ids: readonly number[], radius: number) =>
    ids.flatMap(i => disc(pixels, point(i)[0], point(i)[1], Math.max(1, radius * size)))
  const skin = medianColor(around(CHEEKS, 0.05))
  if (!skin) return null
  // Between the seam and the edge of each lip.
  const lipSpots = [
    [17, 14],
    [84, 87],
    [314, 317],
    [0, 13],
    [37, 82],
    [267, 312],
  ].map(([a, b]) => [(point(a!)[0] + point(b!)[0]) / 2, (point(a!)[1] + point(b!)[1]) / 2] as const)
  const lips =
    size > 60 ? medianColor(lipSpots.flatMap(([x, y]) => disc(pixels, x, y, Math.max(1, 0.012 * size)))) : null
  const iris: Rgb[] = []
  for (const [center, ...rim] of IRISES) {
    const [x, y] = point(center)
    const radius = rim.reduce((sum, i) => sum + Math.hypot(point(i)[0] - x, point(i)[1] - y), 0) / rim.length
    if (radius < 3.5) continue
    // Below the pupil and beside it: lashes shade the top, lamps reflect in it.
    iris.push(...disc(pixels, x, y, 0.82 * radius, (dx, dy) => Math.hypot(dx, dy) > 0.5 * radius && dy > -0.1 * radius))
  }
  iris.sort((a, b) => luminance(a) - luminance(b))
  const hairs = around([52, 105, 282, 334, 65, 295], 0.02).sort((a, b) => luminance(a) - luminance(b))
  return {
    skin,
    lips,
    eyes: medianColor(iris.slice(Math.floor(0.15 * iris.length), Math.ceil(0.85 * iris.length))),
    brows: size > 60 ? medianColor(hairs.slice(0, Math.ceil(0.35 * hairs.length))) : null,
  }
}

/** The colour of the hair above the forehead, or null for a bald or covered head. */
export function hairColor(pixels: Pixels, mask: Mask, face: Face, skin: Rgb): Rgb | null {
  const size = faceLength(face),
    [x, y] = face.points[10]!,
    half = 0.45 * size
  const {width, data} = pixels,
    samples: Rgb[] = []
  let all = 0,
    grain = 0
  for (let py = Math.max(0, Math.floor(y - 0.9 * size)); py < y - 0.04 * size; py++)
    for (let px = Math.max(0, Math.floor(x - half)); px < Math.min(width, x + half); px++) {
      const i = py * width + px
      if (!mask.data[i]) continue
      const color: Rgb = [data[4 * i]!, data[4 * i + 1]!, data[4 * i + 2]!]
      all++
      // Copper hair has the hue of shaded skin, so only what is also as light as skin counts as skin.
      if (skinLike(color, skin) && luminance(color) > 0.6 * luminance(skin)) continue
      samples.push(color)
      const beside = (step: number) => data[4 * (i + (mask.data[i + step] ? step : 0)) + 1]!
      grain += Math.abs(2 * color[1] - beside(-2) - beside(2))
    }
  const hair = samples.length > 0.35 * all && samples.length > 20 ? medianColor(samples) : null
  // Lamps shine on a bald head: paler than the skin, and smooth where hair has strands.
  const shine = hair && luminance(hair) > luminance(skin) && hair[0] - hair[2] < skin[0] - skin[2]
  return shine && grain < 8 * samples.length ? null : hair
}

/** The colour of a beard on the chin, or null. */
export function beardColor(pixels: Pixels, face: Face, skin: Rgb): Rgb | null {
  const size = faceLength(face)
  const chin = medianColor(
    [199, 175, 200, 201, 421].flatMap(i => disc(pixels, face.points[i]![0], face.points[i]![1], 0.03 * size)),
  )
  return chin && luminance(chin) < 0.55 * luminance(skin) && colorGap(chin, skin) > 25 ? chin : null
}

/** Whether a colour is this skin in some light. */
export function skinLike(color: Rgb, skin: Rgb): boolean {
  const [r, g, b] = [LINEAR[color[0] | 0]!, LINEAR[color[1] | 0]!, LINEAR[color[2] | 0]!],
    [sr, sg, sb] = linear(skin)
  const e = 0.003
  const light = luminance([r, g, b]) / Math.max(e, luminance([sr, sg, sb]))
  if (light < 0.22 || light > 2.6) return false
  const red = Math.log((r + e) / (g + e)) - Math.log((sr + e) / (sg + e)),
    blue = Math.log((b + e) / (g + e)) - Math.log((sb + e) / (sg + e))
  // Shade turns skin redder, never greyer: grey cloth is not skin in the dark. Light on dark skin is paler.
  if (light > 1 && luminance([sr, sg, sb]) < 0.14) return red > -0.42 && red < 0.24 && Math.abs(blue) < 0.4
  return light < 0.8
    ? red > -0.2 && red < 0.42 && blue > -0.5 && blue < 0.22
    : Math.abs(red) < 0.24 && Math.abs(blue) < 0.26
}

/** Where a figure shows skin, and where hair: the pixels like `hair` that hang together with the crown. */
export function skinAndHair(pixels: Pixels, mask: Mask, skin: Rgb, hair: Rgb | null) {
  const {width, height} = mask,
    bare = new Uint8Array(width * height),
    strands = new Uint8Array(width * height)
  let top = height
  for (let i = 0; i < bare.length; i++) {
    if (!mask.data[i]) continue
    top = Math.min(top, Math.floor(i / width))
    const color: Rgb = [pixels.data[4 * i]!, pixels.data[4 * i + 1]!, pixels.data[4 * i + 2]!]
    if (hair && colorGap(color, hair) < 17 && !(colorGap(color, skin) < colorGap(color, hair))) strands[i] = 1
    else if (skinLike(color, skin)) bare[i] = 1
  }
  if (hair) {
    const {ids, pieces} = piecesOf({width, height, data: strands})
    const crown = new Set(
      pieces.filter(p => p.top < top + 0.06 * height && p.area > 0.0015 * bare.length).map(p => p.id),
    )
    // Long hair falls in a wide piece. Dark clothes that touch short dark hair in the shade of the neck are not hair.
    let widest = 0,
      ended = false
    // Hair that reaches the knees has run into clothes of its colour: only the head's is certain.
    const deepest = Math.max(0, ...pieces.filter(p => crown.has(p.id)).map(p => p.bottom))
    const end = deepest > top + 0.62 * height ? top + 0.15 * height : height
    for (let y = top; y < height; y++) {
      let count = 0
      for (let i = y * width; i < (y + 1) * width; i++) if (strands[i] && crown.has(ids[i]!)) count++
      if (y < top + 0.1 * height) widest = Math.max(widest, count)
      else if (count < 0.25 * widest || y > end) ended = true
      for (let i = y * width; i < (y + 1) * width; i++) if (ended || !crown.has(ids[i]!)) strands[i] = 0
    }
  }
  // The rim of an arm or a leg mirrors the room; what lies right beside skin is taken for skin.
  let edge = [...bare.keys()].filter(i => bare[i])
  for (let ring = 0; ring < 3; ring++) {
    const next: number[] = []
    for (const i of edge)
      for (const j of [i - 1, i + 1, i - width, i + width])
        if (mask.data[j] && !bare[j] && !strands[j]) {
          bare[j] = 1
          next.push(j)
        }
    edge = next
  }
  return {bare, hair: hair ? strands : null}
}

/** The most common colours of some pixels, most common first, each with its share. */
export function dominantColors(samples: Rgb[], most = 2): {readonly color: Rgb; readonly share: number}[] {
  const out: {color: Rgb; share: number}[] = []
  let left = samples
  while (out.length < most && left.length > 0.12 * samples.length) {
    const start = medianColor(left)!
    let center = left.reduce((best, s) => (colorGap(s, start) < colorGap(best, start) ? s : best), left[0]!)
    let near = left
    for (let pass = 0; pass < 4; pass++) {
      near = left.filter(s => colorGap(s, center) < 16)
      center = medianColor(near) ?? center
    }
    if (!near.length) break
    if (near.length > 0.12 * samples.length) out.push({color: center, share: near.length / samples.length})
    left = left.filter(s => colorGap(s, center) >= 16)
  }
  return out
}

/** The chin's height in a picture, below which clothes start. */
export const chinOf = (face: Face) => face.points[CHIN]![1]

/** Points of features that are not skin themselves: they are hidden when the skin around them is. */
const LIPS = new Set<number>([
  ...FEATURES.mouth,
  ...[11, 12, 15, 16, 38, 41, 42, 62, 72, 73, 74, 76, 77, 85, 86, 89, 90, 96, 179, 180, 183, 184].flatMap(i => [
    i,
    OTHER_SIDE[i]!,
  ]),
])
const UNLIKE_SKIN = new Set<number>([...FEATURES.eyes, ...FEATURES.brows, ...LIPS, ...FEATURES.nose])

/** The points of a face that hair or anything else covers, where the finder guesses. */
export function coveredPoints(pixels: Pixels, face: Face): Set<number> {
  const size = faceLength(face),
    skin = faceColors(pixels, face)?.skin,
    out = new Set<number>()
  if (!skin) return out
  const {points} = face,
    [cx, cy] = points[4]!,
    [l, a, b] = lab(skin)
  const plain: number[] = []
  for (let i = 0; i < SKIN_POINTS; i++) {
    if (UNLIKE_SKIN.has(i)) continue
    plain.push(i)
    const [x, y] = points[i]!
    // Points of the outline lie between the face and what is behind it: look a little further in.
    const seen = medianColor(disc(pixels, x + 0.05 * (cx - x), y + 0.05 * (cy - y), Math.max(1, 0.012 * size)))
    if (!seen) continue
    const [sl, sa, sb] = lab(seen)
    // Skin gets darker towards the edge of a face, but hardly changes its hue.
    if (Math.hypot((sl - l) / (sl < l ? 34 : 22), (sa - a) / 13, (sb - b) / 13) > 1) out.add(i)
  }
  const near = (i: number) =>
    plain
      .map(k => [k, Math.hypot(points[k]![0] - points[i]![0], points[k]![1] - points[i]![1])] as const)
      .sort((p, q) => p[1] - q[1])
      .slice(0, 5)
      .filter(([k]) => out.has(k)).length
  // Lips and lids have colours of their own: hair over lips is rare, and over lids it covers all around them.
  const covered = Array.from({length: SKIN_POINTS}, (_, i) =>
    UNLIKE_SKIN.has(i) ? !LIPS.has(i) && near(i) === 5 : near(i) >= 3,
  )
  return new Set(covered.flatMap((hidden, i) => (hidden ? [i] : [])))
}
