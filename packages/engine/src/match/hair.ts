// Fits the hair to a portrait: finds the hair in the picture, tries the cuts that could be it, and grooms the
// nearest until its outline, seen from where the picture was taken, lies on the one in the picture.
import {GROOM_RANGES, InvalidInput} from '@exhuman/contracts'
import {character} from '../commands/controls.ts'
import {cuts, settings, validateGroom} from '../hair-studio/curves.ts'
import {isEpicGroom, prepareEpicGroom} from '../hair-studio/epic-grooms.ts'
import {isRooted} from '../hair-studio/rooted.ts'
import type {EngineApi} from '../host/page-api.ts'
import type {HairGroom} from '../types/strands.ts'
import {colorGap, corrected, faceColors, hairColor, hexOf, lab, luminance} from './colors.ts'
import {FEATURES, FEATURE_NAMES, type Face, type Point} from './face-points.ts'
import {piecesOf, signedDistance, type Mask} from './mask.ts'
import type {Pixels, Rgb} from './picture.ts'
import {cameraFor, showsSkin} from './portrait.ts'
import {readPictures, type Person, type PictureInput} from './references.ts'
import {canvasOf, shoot, type Shot} from './stage.ts'

const [WIDE, TALL] = [330, 400]
/** Colour of the hair while it is measured: nothing else on a person is this green. */
const MARKER = '#00c800'
/** Strands while the outline is measured; it needs no more. */
const SPARSE = 6000

type Values = Record<string, number>
/** A cut with its groom values. `fringe.volume` is the volume of that zone. */
interface Style {
  readonly cut: string
  readonly values: Values
}

export interface HairMatchRequest {
  readonly pictures: ReadonlyArray<PictureInput>
  readonly style?: string | undefined
  readonly rounds: number
}

/** The picture on the grid of the character's own portrait. */
interface Wanted {
  readonly pixels: Pixels
  readonly canvas: HTMLCanvasElement
  readonly mask: Mask
  /** Signed distance to the outline of the hair. */
  readonly near: Float32Array
  /** 0 where the picture ends, more around the face, where the hair makes the likeness. */
  readonly weight: Float32Array
  readonly limit: number
  readonly color: Rgb
}

const ZONES = {fringe: '1', sides: '2', back: '3'} as const

export function groomOf({cut, values}: Style): HairGroom {
  const groom = settings(cut)
  for (const [key, value] of Object.entries(values)) {
    const [zone, own] = key.split('.') as [keyof typeof ZONES, string?]
    if (own) (groom.zones[ZONES[zone]] ??= {})[own as 'volume'] = value
    else Object.assign(groom, {[key]: value})
  }
  return groom
}

/** What can be moved on a cut, from what changes most to the details. */
function controlsOf(cut: string): [key: string, step: number][] {
  if (!isRooted(cut))
    return [
      ['length', 16],
      ['volume', 24],
      ['sides.volume', 24],
    ]
  return [
    ['length', 14],
    ['part', 24],
    ['volume', 24],
    ['tuckLeft', 24],
    ['tuckRight', 24],
    ['fringe.volume', 24],
    ['sides.volume', 24],
    ['crown', 24],
    ['hairline', 30],
    ['bangs', 24],
    ['back.length', 14],
  ]
}

/** A parting further out than this runs along the hairline and lays the hair over the forehead. */
const PART = [-65, 65] as const
const rangeOf = (key: string) =>
  key === 'part' ? PART : GROOM_RANGES[(key.split('.')[1] ?? key) as keyof typeof GROOM_RANGES]

/** What is as dark as hair but is none, with how far around the finder's point, in lengths of the face. */
const BROWS_AND_EYES = [...FEATURES.brows, ...FEATURES.eyes].map(i => [i, 0.055] as const)
function disc([cx, cy]: Point, radius: number, width: number, height: number, visit: (index: number) => void) {
  for (let y = Math.max(0, Math.floor(cy - radius)); y <= Math.min(height - 1, cy + radius); y++)
    for (let x = Math.max(0, Math.floor(cx - radius)); x <= Math.min(width - 1, cx + radius); x++)
      if ((x - cx) ** 2 + (y - cy) ** 2 <= radius * radius) visit(y * width + x)
}

/**
 * The hair of a person: what hangs together with the crown and is nearer to the colours of the hair than to
 * those of the skin and the clothes.
 */
export function findHair(pixels: Pixels, figure: Mask, face: Face, skin: Rgb, hair: Rgb): Mask {
  const {width, height, data} = pixels
  const at = (i: number): Rgb => [data[4 * i]!, data[4 * i + 1]!, data[4 * i + 2]!]
  const [hl, ha, hb] = lab(hair),
    [sl, sa, sb] = lab(skin)
  const chroma = Math.hypot(ha, hb),
    size = Math.hypot(...([0, 1].map(c => face.points[168]![c]! - face.points[152]![c]!) as [number, number]))
  const like = new Uint8Array(width * height)
  for (let i = 0; i < like.length; i++) {
    if (!figure.data[i]) continue
    const [l, a, b] = lab(at(i))
    // Light and shade run along every lock: in brightness hair is wide, and its colour fades in the dark.
    const shade = Math.min(1.25, Math.max(0.3, l / Math.max(8, hl)))
    const own = Math.hypot(Math.max(0, Math.abs(l - hl) - 16) * 0.8, a - ha * shade, b - hb * shade),
      lit = Math.min(1.1, Math.max(0.4, l / Math.max(8, sl)))
    const other = Math.hypot((l - sl) * 0.6, a - sa * lit, b - sb * lit)
    like[i] = own < 12 + 0.25 * chroma && own < other ? 1 : 0
  }
  // Brows, lashes, lips and nostrils are as dark as hair, but they lie inside the face.
  const [cx, cy] = [0, 1].map(c => face.points[168]![c]! * 0.45 + face.points[152]![c]! * 0.55) as [number, number]
  const eyes = Math.abs(face.points[33]![0] - face.points[263]![0]) / 2
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++)
      if (((x - cx) / (0.98 * eyes)) ** 2 + ((y - cy) / (0.62 * size)) ** 2 < 1) like[y * width + x] = 0
  for (const [i, radius] of BROWS_AND_EYES)
    disc(face.points[i]!, radius * size, width, height, k => {
      like[k] = 0
    })
  const mask = {width, height, data: closed({width, height, data: like}, 1)}
  const {ids, pieces} = piecesOf(mask)
  const crown = pieces.filter(p => p.area > 0.002 * like.length && p.top < cy - 0.35 * size)
  const keep = new Set(crown.map(p => p.id))
  // Lengths that the face or an ear cuts off from the crown.
  for (const p of pieces)
    if (p.area > 0.004 * like.length && p.top < cy + 0.6 * size && p.bottom > cy - 0.2 * size) keep.add(p.id)
  const out = {width, height, data: new Uint8Array(ids.length).map((_, i) => (keep.has(ids[i]!) ? 1 : 0))}
  // Gleams are holes in the colour, not in the hair.
  const holes = piecesOf(out, 0)
  const small = new Set(holes.pieces.filter(p => p.area < 0.0012 * like.length).map(p => p.id))
  for (let i = 0; i < like.length; i++) if (small.has(holes.ids[i]!)) out.data[i] = 1
  return out
}

/** Gaps of up to two `radius` closed. */
function closed(mask: Mask, radius: number): Uint8Array {
  const grown = signedDistance(mask, radius + 2)
  const fat = {...mask, data: Uint8Array.from(grown, d => (d > -radius - 0.5 ? 1 : 0))}
  return Uint8Array.from(signedDistance(fat, radius + 2), d => (d > radius ? 1 : 0))
}

/** The affine that lays the features found in the picture on the character's. */
function overlay(wanted: Face, drawn: Face): [a: number, b: number, x: number, y: number] {
  const ids: number[] = FEATURE_NAMES.flatMap(name => [...FEATURES[name]])
  const mean = ({points}: Face, c: 0 | 1) => ids.reduce((sum, i) => sum + points[i]![c], 0) / ids.length
  const [fx, fy, tx, ty] = [mean(wanted, 0), mean(wanted, 1), mean(drawn, 0), mean(drawn, 1)]
  let [re, im, size] = [0, 0, 0]
  for (const i of ids) {
    const [u, v] = [wanted.points[i]![0] - fx, wanted.points[i]![1] - fy],
      [s, t] = [drawn.points[i]![0] - tx, drawn.points[i]![1] - ty]
    re += u * s + v * t
    im += u * t - v * s
    size += u * u + v * v
  }
  const [a, b] = [re / size, im / size]
  return [a, b, tx - a * fx + b * fy, ty - b * fx - a * fy]
}

function layPicture(person: Person & {readonly face: Face}, drawn: Face): Wanted | string {
  const {face, figure, canvas: source} = person
  if (!figure) return 'the person cannot be told from the background'
  const colors = faceColors(person.pixels, face),
    color = colors && hairColor(person.pixels, figure.mask, face, colors.skin)
  if (!colors || !color) return 'no hair shows above the forehead'
  const [a, b, x0, y0] = overlay(face, drawn)
  const put = (image: HTMLCanvasElement) => {
    const {canvas, g} = canvasOf(WIDE, TALL)
    g.setTransform(a, b, -b, a, x0, y0)
    g.drawImage(image, 0, 0)
    g.setTransform(1, 0, 0, 1, 0, 0)
    return {canvas, pixels: g.getImageData(0, 0, WIDE, TALL)}
  }
  // A browser skips pixels when it shrinks a picture a lot at once.
  let small = source,
    shrunk = 1
  const own = Math.hypot(a, b)
  while (own * shrunk < 0.5) {
    const {canvas, g} = canvasOf(small.width / 2, small.height / 2)
    g.drawImage(small, 0, 0, canvas.width, canvas.height)
    small = canvas
    shrunk *= 2
  }
  const {canvas, g} = canvasOf(WIDE, TALL)
  g.setTransform(a * shrunk, b * shrunk, -b * shrunk, a * shrunk, x0, y0)
  g.drawImage(small, 0, 0)
  g.setTransform(1, 0, 0, 1, 0, 0)
  const pixels = g.getImageData(0, 0, WIDE, TALL)
  const outline = canvasOf(figure.mask.width, figure.mask.height),
    image = outline.g.createImageData(figure.mask.width, figure.mask.height)
  for (let i = 0; i < figure.mask.data.length; i++) if (figure.mask.data[i]) image.data[4 * i + 3] = 255
  outline.g.putImageData(image, 0, 0)
  const alpha = put(outline.canvas).pixels.data
  const body: Mask = {
    width: WIDE,
    height: TALL,
    data: Uint8Array.from({length: WIDE * TALL}, (_, i) => (alpha[4 * i + 3]! > 127 ? 1 : 0)),
  }
  const laid: Face = {turn: face.turn, points: face.points.map(([x, y]) => [a * x - b * y + x0, b * x + a * y + y0])}
  const mask = findHair(pixels, body, laid, colors.skin, color)
  const size = Math.hypot(laid.points[168]![0] - laid.points[152]![0], laid.points[168]![1] - laid.points[152]![1]),
    limit = 0.16 * size,
    [mx, my] = laid.points[168]!
  const weight = Float32Array.from({length: WIDE * TALL}, (_, i) => {
    const [x, y] = [i % WIDE, Math.floor(i / WIDE)]
    if (pixels.data[4 * i + 3]! < 200) return 0
    return 1 + 2 * Math.exp(-(((x - mx) / (0.75 * size)) ** 2) - ((y - my - 0.15 * size) / (0.75 * size)) ** 2)
  })
  // Hair may lie over them, or not: nobody can tell.
  for (const [i, radius] of BROWS_AND_EYES)
    disc(laid.points[i]!, radius * size, WIDE, TALL, k => {
      weight[k] = 0
    })
  return {pixels, canvas, mask, near: signedDistance(mask, limit), weight, limit, color}
}

/** The head in a shot: the grid's part of it, `more` times as large. */
interface View {
  readonly canvas: HTMLCanvasElement
  readonly pixels: Pixels
}
const FRAME = [2 * WIDE, 2 * TALL] as const
/** Where the grid begins in a frame, as a share of it. */
const [LEFT, TOP] = [0.25, 0.22]
function headOf({canvas: from}: Shot, more = 1): View {
  const {canvas, g} = canvasOf(more * WIDE, more * TALL)
  g.drawImage(
    from,
    LEFT * from.width,
    TOP * from.height,
    from.width / 2,
    from.height / 2,
    0,
    0,
    canvas.width,
    canvas.height,
  )
  return {canvas, pixels: g.getImageData(0, 0, canvas.width, canvas.height)}
}

const markedIn = ({data, width, height}: Pixels): Mask => {
  const out = new Uint8Array(width * height)
  for (let i = 0; i < out.length; i++) {
    const [r, g, b] = [data[4 * i]!, data[4 * i + 1]!, data[4 * i + 2]!]
    if (data[4 * i + 3]! > 80 && g > 1.35 * Math.max(r, b) && g > 6) out[i] = 1
  }
  return {width, height, data: closed({width, height, data: out}, 1)}
}

/** 0 when both outlines are the same, about 1 when nothing is in its place. */
function apart({near, weight, mask, limit}: Wanted, drawn: Mask): number {
  const own = signedDistance(drawn, limit)
  let sum = 0,
    area = 0
  for (let i = 0; i < own.length; i++) {
    sum += (weight[i]! * Math.abs(own[i]! - near[i]!)) / (2 * limit)
    area += weight[i]! * mask.data[i]!
  }
  return sum / Math.max(1, area)
}

export function overlapOf({mask, weight}: Pick<Wanted, 'mask' | 'weight'>, drawn: Mask): number {
  let both = 0,
    either = 0
  for (let i = 0; i < drawn.data.length; i++) {
    if (!weight[i]) continue
    both += mask.data[i]! & drawn.data[i]!
    either += mask.data[i]! | drawn.data[i]!
  }
  return both / Math.max(1, either)
}

function drawSheet(wanted: Wanted, shot: View, drawn: Mask): string {
  const {canvas, g} = canvasOf(3 * WIDE, TALL)
  g.fillStyle = '#c9ccce'
  g.fillRect(0, 0, canvas.width, canvas.height)
  g.drawImage(wanted.canvas, 0, 0)
  g.drawImage(shot.canvas, WIDE, 0, WIDE, TALL)
  const image = g.createImageData(WIDE, TALL)
  for (let i = 0; i < drawn.data.length; i++) {
    const kind = wanted.mask.data[i]! + 2 * drawn.data[i]!
    const color = kind === 3 ? [51, 56, 59] : kind === 1 ? [210, 69, 58] : kind === 2 ? [47, 111, 208] : [201, 204, 206]
    image.data.set([...color, 255], 4 * i)
  }
  g.putImageData(image, 2 * WIDE, 0)
  return canvas.toDataURL('image/png').split(',')[1]!
}

/** The median colour of the hair where both have hair. */
function colorIn(pixels: Pixels, where: ReadonlyArray<Mask>): Rgb | null {
  const list: Rgb[] = []
  for (let i = 0; i < pixels.width * pixels.height; i++)
    if (where.every(m => m.data[i])) list.push([pixels.data[4 * i]!, pixels.data[4 * i + 1]!, pixels.data[4 * i + 2]!])
  if (list.length < 50) return null
  list.sort((p, q) => luminance(p) - luminance(q))
  const middle = list.slice(Math.floor(0.35 * list.length), Math.ceil(0.65 * list.length))
  return [0, 1, 2].map(c => middle.reduce((s, p) => s + p[c]!, 0) / middle.length) as Rgb
}

export async function matchHair(h: EngineApi, {pictures, style, rounds}: HairMatchRequest) {
  const {ctx} = h
  const {people, notes} = await readPictures(pictures)
  const person = people
    .filter(showsSkin)
    .sort((p, q) => Math.abs(p.face.turn) - Math.abs(q.face.turn) || 0)
    .find(p => Math.abs(p.face.turn) < 25)
  if (!person)
    throw new InvalidInput({
      reason: 'No picture shows a face that is large enough and from the front.',
      hint: 'Use a portrait from the front with all of the hair in it.',
    })
  const start = ctx.snapshot()
  const wear = (next: Style | null, options: {color?: string; density?: number} = {}) =>
    h.edit(
      s => {
        if (!next) {
          s.look.hair = 'none'
          return
        }
        const groom = groomOf(next)
        if (options.density) groom.density = Math.min(groom.density, options.density)
        validateGroom(groom, false)
        delete s.attachments.groom
        Object.assign(s.look, {hair: 'studio', groom, showHair: true, head: 'none', shade: 'studio'})
        if (options.color) s.look.hairColor = options.color
      },
      {scene: true},
    )
  try {
    await h.edit(
      s => {
        s.look.light = 'even'
      },
      {scene: true},
    )
    await wear(null)
    const view = await cameraFor(h, person.face)
    const {positions} = character(h).model
    const eyes = positions[3 * 16642 + 1]! - 0.11
    const orbit = {...view, target: [0, eyes - 0.075, 0.02] as const}
    const framed = {...orbit, distance: Math.max(1, view.distance)}
    const look = async (more = 1) => headOf(await shoot(h, framed, more * FRAME[0], more * FRAME[1]), more)
    const bare = await look(2)
    const drawnFace = await faceIn(bare)
    if (!drawnFace)
      throw new InvalidInput({reason: "The character's own face is hidden.", hint: 'Take off what covers it.'})
    const wanted = layPicture(person, drawnFace)
    if (typeof wanted === 'string')
      throw new InvalidInput({
        reason: `The hair in ${person.from} cannot be measured: ${wanted}.`,
        hint: 'Use a portrait on a plain background with all of the hair in it, or set the hair by eye.',
      })
    const seen = new Map<string, {cost: number; mask: Mask}>()
    const measure = async (next: Style) => {
      const key = [
        next.cut,
        ...Object.entries(next.values)
          .map(([k, v]) => `${k}=${v}`)
          .toSorted((p, q) => p.localeCompare(q)),
      ].join()
      const known = seen.get(key)
      if (known) return known
      await wear(next, {color: MARKER, density: SPARSE})
      const mask = markedIn((await look()).pixels)
      const found = {cost: apart(wanted, mask), mask}
      seen.set(key, found)
      return found
    }
    const installed = await h.installedGrooms()
    const own = start.look.groom?.cut
    const names = style
      ? [style]
      : [
          ...new Set([
            ...Object.keys(cuts).filter(isRooted),
            ...installed.map(g => g.cut),
            ...(own && own !== 'custom' ? [own] : []),
          ]),
        ]
    for (const cut of names) if (isEpicGroom(cut)) await prepareEpicGroom(cut)
    const candidates = names.flatMap(cut =>
      isRooted(cut) ? [-45, 0, 45].map(part => ({cut, values: {part}})) : [{cut, values: {}}],
    )
    const ranked: {style: Style; cost: number}[] = []
    for (const candidate of candidates) ranked.push({style: candidate, cost: (await measure(candidate)).cost})
    ranked.sort((p, q) => p.cost - q.cost)
    const nearest = new Map<string, {style: Style; cost: number}>()
    for (const r of ranked) if (!nearest.has(r.style.cut)) nearest.set(r.style.cut, r)
    /** Steps along one control after another, each time as far as it helps. */
    const refine = async (from: {style: Style; cost: number}, passes: number, first: number) => {
      let best = from
      const base = groomOf({cut: from.style.cut, values: {}}) as unknown as Values
      for (let pass = 0; pass < passes; pass++) {
        const before = best.cost
        for (const [key, size] of controlsOf(best.style.cut)) {
          const [min, max] = rangeOf(key),
            step = size / 2 ** (pass + first)
          for (const way of [1, -1]) {
            let moved = false
            for (let far = 0; far < 3; far++) {
              const now =
                best.style.values[key] ??
                best.style.values[key.split('.')[1] ?? ''] ??
                base[key.split('.')[1] ?? key] ??
                0
              const value = Math.round(Math.max(min, Math.min(max, now + way * step)))
              if (value === now) break
              const next = {cut: best.style.cut, values: {...best.style.values, [key]: value}}
              const {cost} = await measure(next)
              if (cost > best.cost - 0.001) break
              best = {style: next, cost}
              moved = true
            }
            if (moved) break
          }
        }
        if (before - best.cost < 0.004) break
      }
      return best
    }
    // The cut that is nearest as it comes need not be the nearest once it is groomed.
    const hopeful = [...nearest.values()].slice(0, style ? 1 : 3)
    const groomed = []
    for (const candidate of hopeful) groomed.push(await refine(candidate, 1, 0))
    groomed.sort((p, q) => p.cost - q.cost)
    const best = rounds > 1 ? await refine(groomed[0]!, rounds - 1, 1) : groomed[0]!
    const {mask} = await measure(best.style)
    // The colour in the picture's own, even light.
    let color: Rgb = wanted.color
    let off = 100
    const target = colorIn(wanted.pixels, [wanted.mask, mask]) ?? wanted.color
    let shot = bare
    for (let k = 0; k < 4; k++) {
      await wear(best.style, {color: hexOf(color)})
      shot = await look(2)
      const small = shrink(shot)
      const now = colorIn(small, [wanted.mask, mask])
      if (!now) break
      off = colorGap(now, target)
      if (off < 2) break
      color = corrected(color, now, target)
    }
    const title =
      installed.find(g => g.cut === best.style.cut)?.name ?? cuts[best.style.cut as keyof typeof cuts] ?? best.style.cut
    const groom = groomOf(best.style)
    await h.restore(start)
    await h.edit(
      s => {
        delete s.attachments.groom
        Object.assign(s.look, {
          hair: 'studio',
          groom: {...groom, title, libraryId: installed.find(g => g.cut === best.style.cut)?.id ?? '', recentId: ''},
          hairColor: hexOf(color),
          showHair: true,
          head: 'none',
          shade: 'studio',
        })
      },
      {scene: true, panel: true},
    )
    return {
      style: best.style.cut,
      groom: best.style.values,
      color: hexOf(color),
      colorOff: Math.round(10 * off) / 10,
      overlap: Math.round(1000 * overlapOf(wanted, mask)) / 1000,
      next: [...nearest.keys()].filter(cut => cut !== best.style.cut).slice(0, 3),
      notes,
      imageBase64: drawSheet(wanted, shot, mask),
    }
  } catch (error) {
    await h.restore(start)
    throw error
  }
}

/** The face in a shot of twice the grid's size, on the grid. */
async function faceIn(shot: View): Promise<Face | null> {
  const {findFace} = await import('./landmarks.ts')
  const {canvas} = shot
  const face = await findFace(canvas, {left: 0, top: 0, right: canvas.width, bottom: canvas.height})
  return face && {...face, points: face.points.map(([x, y]) => [x / 2, y / 2])}
}

function shrink(shot: View): Pixels {
  const {g} = canvasOf(WIDE, TALL)
  g.drawImage(shot.canvas, 0, 0, WIDE, TALL)
  return g.getImageData(0, 0, WIDE, TALL)
}
