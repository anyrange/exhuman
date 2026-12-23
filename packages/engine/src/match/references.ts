// Reads the reference pictures: finds the people in them, what each one shows, and lays every whole figure on
// the grid of the fit.
import {InvalidInput} from '@exhuman/contracts'
import {gridHeight, gridTop, ROWS} from './body.ts'
import {beardColor, faceColors, hairColor, skinAndHair, type FaceColors} from './colors.ts'
import {faceLength, type Face} from './face-points.ts'
import {findFace} from './landmarks.ts'
import {resample, type Mask} from './mask.ts'
import {figuresOf, segment, type Figure, type Pixels, type Rgb} from './picture.ts'
import {canvasOf, decode} from './stage.ts'

export interface PictureInput {
  readonly name: string
  readonly base64: string
  readonly view?: string
  readonly area?: readonly [number, number, number, number]
  /** Which file it is, to remember with what is read from it. */
  readonly source?: PictureSource
}

export interface PictureSource {
  readonly picture: string
  readonly sha256: string
}

export type ViewName = 'front' | 'three-quarter' | 'left' | 'right' | 'back'

export interface Person {
  readonly from: string
  readonly source?: PictureSource | undefined
  /** What the caller said it shows. */
  readonly said: string | undefined
  readonly canvas: HTMLCanvasElement
  readonly pixels: Pixels
  readonly figure: Figure | null
  readonly face: Face | null
  readonly backdrop: Rgb
}

const LONGEST = 2000

export async function readPictures(
  pictures: ReadonlyArray<PictureInput>,
): Promise<{people: Person[]; notes: string[]}> {
  const people: Person[] = [],
    notes: string[] = []
  for (const {name, base64, view, area = [0, 0, 1, 1], source} of pictures) {
    const bytes = Uint8Array.from(atob(base64), c => c.charCodeAt(0))
    const image = await decode(bytes).catch(() => null)
    if (!image)
      throw new InvalidInput({
        reason: `${name} is not a picture Chrome can read.`,
        hint: 'Use a PNG, JPEG or WebP file.',
      })
    const [w, h] = [area[2] * image.width, area[3] * image.height]
    if (w < 32 || h < 32)
      throw new InvalidInput({reason: `The part of ${name} is too small to match.`, hint: 'Give a larger --area.'})
    const scale = Math.min(1, LONGEST / Math.max(w, h))
    const {canvas, g} = canvasOf(w * scale, h * scale)
    // A transparent picture has no backdrop; its own colours may hide a dark figure on black.
    g.fillStyle = '#d4d4d4'
    g.fillRect(0, 0, canvas.width, canvas.height)
    g.drawImage(image, area[0] * image.width, area[1] * image.height, w, h, 0, 0, canvas.width, canvas.height)
    const pixels = g.getImageData(0, 0, canvas.width, canvas.height)
    const cut = segment(pixels)
    const whole = {left: 0, top: 0, right: canvas.width, bottom: canvas.height}
    const figures = 'mask' in cut ? figuresOf(cut.mask) : []
    const backdrop: Rgb = 'mask' in cut ? cut.backdrop : [128, 128, 128]
    let portrait = view === 'face' || !figures.length || (figures.length === 1 && figures[0]!.cropped)
    let face = portrait || figures.length > 1 || (view && view !== 'front') ? null : await findFace(canvas, whole)
    // A light sweater on a light backdrop is cut away with it, and the head alone passes for a whole figure.
    const headOnly = face !== null && isHeadOnly(face, figures[0]!)
    if (headOnly) portrait = true
    if (portrait) {
      face ??= (await findFace(canvas, whole)) ?? (await smallFace(canvas))
      if (!face)
        throw new InvalidInput({
          reason:
            'refused' in cut
              ? `${name} cannot be used: ${cut.refused}, and there is no clear face in it.`
              : `There is no whole person and no clear face in ${name}.`,
          hint: 'Cut the person out onto a plain background, or point at them with --area left,top,width,height.',
        })
      if ('refused' in cut && view !== 'face') notes.push(`${name}: only the face was used, because ${cut.refused}`)
      people.push({
        from: name,
        source,
        said: headOnly ? 'face' : (view ?? 'face'),
        canvas,
        pixels,
        figure: figures[0] ?? null,
        face,
        backdrop,
      })
      continue
    }
    for (const figure of figures) {
      const tall = figure.bottom - figure.top,
        middle = (figure.left + figure.right) / 2
      const head = {
        left: middle - 0.13 * tall,
        right: middle + 0.13 * tall,
        top: figure.top - 0.03 * tall,
        bottom: figure.top + 0.23 * tall,
      }
      const face = view === 'back' ? null : await findFace(canvas, head, `rgb(${backdrop.map(Math.round).join()})`)
      // A face smaller than this, or on the back of a head, is a mistake of the finder.
      const plausible = face && faceLength(face) > 0.05 * tall && faceLength(face) < 0.14 * tall ? face : null
      people.push({
        from: name,
        source,
        said: figures.length === 1 ? view : undefined,
        canvas,
        pixels,
        figure,
        face: plausible,
        backdrop,
      })
    }
  }
  return {people, notes}
}

/** From brows to chin a face is less than a tenth of a whole figure. */
export const isHeadOnly = (face: Pick<Face, 'points'>, {top, bottom}: Pick<Figure, 'top' | 'bottom'>): boolean =>
  faceLength(face) > 0.16 * (bottom - top)

/** The finder misses faces that fill little of a picture: look closer at its upper half, middle first. */
async function smallFace(canvas: HTMLCanvasElement): Promise<Face | null> {
  const {width, height} = canvas
  for (const share of [0.5, 0.3])
    for (const across of [0.5, 0.25, 0.75]) {
      const half = (share * Math.max(width, height)) / 2,
        x = across * width,
        y = Math.min(half, height / 2)
      const face = await findFace(canvas, {left: x - half, right: x + half, top: y - half, bottom: y + half})
      if (face) return face
    }
  return null
}

/** A whole figure on the grid the outlines are compared on. */
export interface Laid {
  readonly width: number
  readonly height: number
  readonly mask: Mask
  readonly pixels: Pixels
  readonly toGrid: (x: number, y: number) => readonly [number, number]
  readonly scale: number
}

const SIDES = 44

export function layOut({canvas, figure}: Person): Laid {
  const {left, right, top, bottom, mask} = figure!
  const scale = (bottom - top) / ROWS,
    width = Math.ceil((right - left) / scale) + 2 * SIDES
  const [x0, y0] = [left - SIDES * scale, top - gridTop * scale]
  const {g} = canvasOf(width, gridHeight)
  g.drawImage(canvas, x0, y0, width * scale, gridHeight * scale, 0, 0, width, gridHeight)
  return {
    width,
    height: gridHeight,
    mask: resample(mask, x0, y0, scale, width, gridHeight),
    pixels: g.getImageData(0, 0, width, gridHeight),
    toGrid: (x, y) => [(x - x0) / scale, (y - y0) / scale],
    scale,
  }
}

export interface PersonColors extends FaceColors {
  readonly hair: Rgb | null
  readonly beard: Rgb | null
}

/** The colours of the person, from the picture that shows the face largest. */
export function personColors(people: ReadonlyArray<Person>): PersonColors | null {
  const best = people
    .filter(p => p.face && Math.abs(p.face.turn) < 25)
    .sort((a, b) => faceLength(b.face!) - faceLength(a.face!))[0]
  if (!best?.face) return null
  const colors = faceColors(best.pixels, best.face)
  if (!colors) return null
  const hair = best.figure ? hairColor(best.pixels, best.figure.mask, best.face, colors.skin) : null
  return {...colors, hair, beard: beardColor(best.pixels, best.face, colors.skin)}
}

export const coverOf = (laid: Laid, colors: {readonly skin: Rgb; readonly hair: Rgb | null} | null) =>
  colors ? skinAndHair(laid.pixels, laid.mask, colors.skin, colors.hair) : {bare: null, hair: null}

/**
 * The rows, as shares of the height, that a skirt or a long coat hides: at a hem the figure suddenly becomes
 * much narrower, well above the feet.
 */
export function drapedRows({mask, width}: Pick<Laid, 'mask' | 'width'>): readonly [number, number] | null {
  // Hands beside the skirt are not part of it.
  const widthAt = (row: number) => {
    const y = gridTop + Math.round(row * ROWS)
    let run = 0,
      sum = 0,
      count = 0
    for (let x = 0; x <= width; x++)
      if (x < width && mask.data[y * width + x]) run++
      else {
        if (run > 0.045 * ROWS || (row > 0.75 && run > 0.02 * ROWS)) {
          sum += run
          count++
        }
        run = 0
      }
    return {sum, count}
  }
  for (let row = 0.92; row > 0.58; row -= 0.004) {
    const [above, below] = [widthAt(row - 0.018), widthAt(row + 0.018)]
    if (above.count === 1 && below.count > 0 && above.sum > 1.35 * below.sum && above.sum > 0.14 * ROWS)
      return [0.42, row]
  }
  return null
}
