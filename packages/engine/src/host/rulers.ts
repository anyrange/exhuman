// The scale of `render --rulers`: heights along the side, widths along the bottom, and named levels of the body.
// Marks are computed first and painted after, so that the tests can read them.
import type {Stage} from '../types/stage.ts'
import type {EpicFrame} from '../types/frame.ts'
import {Vector3} from 'three'

export interface Level {
  readonly name: string
  /** Metres above the soles. */
  readonly height: number
}

export interface RulerScene {
  readonly width: number
  readonly height: number
  /** Pixels of a point beside the axis of the body: metres to the right in the picture, metres above the soles. */
  readonly pixel: (across: number, up: number) => readonly [number, number]
  readonly levels: readonly Level[]
  readonly top: number
  /** At a slant, widths would be foreshortened. */
  readonly widths: boolean
}

export interface Marks {
  readonly font: number
  readonly lines: readonly {x: number; y: number; width: number; height: number; faint: boolean}[]
  readonly texts: readonly {text: string; x: number; y: number; width: number}[]
}

const steps = [0.01, 0.02, 0.05, 0.1, 0.2, 0.5]
const cm = (metres: number): string => String(Math.round(metres * 100))
/** Close enough for digits and lower case letters in a sans-serif face. */
const widthOf = (text: string, font: number): number =>
  Math.ceil(
    Array.from(text).reduce((sum, letter) => sum + (letter === ' ' ? 0.28 : letter === 'm' ? 0.83 : 0.54), 0) * font,
  )

export function rulerMarks({width, height, pixel, levels, top, widths}: RulerScene): Marks {
  const font = Math.max(11, Math.round(height / 48)),
    pad = Math.round(font * 0.5)
  const lines: Marks['lines'][number][] = [],
    texts: Marks['texts'][number][] = []
  const line = (x: number, y: number, w: number, h: number, faint = false) =>
    lines.push({x: Math.round(x), y: Math.round(y), width: Math.round(w), height: Math.round(h), faint})
  const text = (value: string, x: number, y: number) =>
    texts.push({text: value, x: Math.round(x), y: Math.round(y), width: widthOf(value, font)})
  const [axis, sole] = pixel(0, 0),
    metre = sole - pixel(0, 1)[1]
  // 10 cm in every view of the whole body, finer where a close view would show one tick or none.
  const tick = height / metre > 0.6 ? 0.1 : (steps.find(step => step * metre >= font * 1.2) ?? 0.5),
    labelEvery = [1, 2, 5, 10].find(n => n * tick * metre >= font * 1.5) ?? 10

  const left = pad,
    least = Math.max(0, Math.ceil((sole - height) / metre / tick)),
    most = Math.min(Math.ceil(top / tick - 1e-6), Math.floor(sole / metre / tick))
  if (most <= least) return {font, lines, texts}
  const y = (up: number) => sole - up * metre
  line(left, y(most * tick), 1, (most - least) * tick * metre)
  for (let i = least; i <= most; i++) {
    const labelled = i % labelEvery === 0
    line(left, y(i * tick), labelled ? font * 0.7 : font * 0.4, 1)
    if (labelled)
      text(cm(i * tick) + (i === most || i + labelEvery > most ? ' cm' : ''), left + font * 0.9, y(i * tick))
  }

  if (widths) {
    const base = Math.min(height - font * 2.2, sole + font),
      reach = Math.min(axis - 5 * font, width - axis - 2 * font),
      count = Math.min(10, Math.floor(reach / metre / tick)),
      every = [1, 2, 5, 10].find(n => n * tick * metre >= font * 2.6) ?? 10
    if (count > 0) {
      line(axis - count * tick * metre, base, 2 * count * tick * metre, 1)
      for (let i = -count; i <= count; i++) {
        const x = axis + i * tick * metre,
          labelled = i % every === 0
        line(x, base, 1, labelled ? font * 0.6 : font * 0.35)
        if (!labelled) continue
        const label = cm(Math.abs(i) * tick)
        text(label, x - widthOf(label, font) / 2, base + font * 1.3)
      }
    }
  }

  // Labels of levels that lie close together move apart; their lines stay where they are.
  let next = -Infinity
  for (const {name, height: up} of [...levels].sort((a, b) => b.height - a.height)) {
    const at = y(up)
    if (at < font * 0.6 || at > height - font * 2.8) continue
    const label = `${name} ${cm(up)}`,
      place = Math.max(at, next)
    next = place + font * 1.35
    const x = width - pad - widthOf(label, font)
    for (let dash = left + font * 3.6; dash < x - pad; dash += 12) line(dash, at, Math.min(5, x - pad - dash), 1, true)
    text(label, x, place)
  }
  return {font, lines, texts}
}

interface Pen {
  fillStyle: string | CanvasGradient
  font: string
  textBaseline: CanvasTextBaseline
  fillRect: (x: number, y: number, w: number, h: number) => void
  fillText: (text: string, x: number, y: number) => void
}

/** Light marks with a dark edge, readable on a dark studio and on a white background. */
export function paintMarks(pen: Pen, {font, lines, texts}: Marks): void {
  for (const {x, y, width, height, faint} of lines) {
    pen.fillStyle = faint ? 'rgba(10,12,16,0.28)' : 'rgba(10,12,16,0.5)'
    pen.fillRect(x + (height > width ? 1 : 0), y + (height > width ? 0 : 1), Math.max(1, width), Math.max(1, height))
    pen.fillStyle = faint ? 'rgba(255,255,255,0.55)' : 'rgba(255,255,255,0.9)'
    pen.fillRect(x, y, Math.max(1, width), Math.max(1, height))
  }
  pen.font = `${font}px sans-serif`
  pen.textBaseline = 'middle'
  for (const {text, x, y, width} of texts) {
    pen.fillStyle = 'rgba(10,12,16,0.55)'
    pen.fillRect(x - 3, y - Math.round(font * 0.62), width + 6, Math.round(font * 1.24))
    pen.fillStyle = '#ffffff'
    pen.fillText(text, x, y)
  }
}

/** `Under chin` of `head/landmarks.ts`. */
const CHIN = 2982
/** The tapes that measure these places, by control: they follow the body and its pose. */
const tapes = [
  ['shoulders', 21],
  ['chest', 1],
  ['waist', 4],
  ['hip', 7],
  ['knee', 12],
] as const

function levelsOf({positions, samples}: EpicFrame): Level[] {
  const levels: Level[] = [{name: 'chin', height: positions[3 * CHIN + 1] ?? NaN}]
  for (const [name, id] of tapes) {
    const tape = samples?.[id]
    if (!tape?.length) continue
    let sum = 0
    for (const [i = 0, j = 0, k = 0, u = 0, v = 0, w = 0] of tape)
      sum += u * positions[3 * i + 1]! + v * positions[3 * j + 1]! + w * positions[3 * k + 1]!
    levels.push({name, height: sum / tape.length})
  }
  return levels.filter(({height}) => Number.isFinite(height))
}

/** From here on a picture looks down or up at the body, and one scale no longer holds for all of it. */
const LEVEL_VIEW = 0.12

/** The scene of the rulers as the camera sees it, or null in a view from above, below or at a slope. */
export function rulerScene(
  {camera, model, figure}: Pick<Stage, 'camera' | 'model' | 'figure'>,
  width: number,
  height: number,
): RulerScene | null {
  if (!model || !('samples' in model)) return null
  const frame = model as EpicFrame,
    forward = camera.getWorldDirection(new Vector3())
  if (Math.abs(forward.y) > LEVEL_VIEW) return null
  const right = new Vector3(-forward.z, 0, forward.x).normalize(),
    offset = figure.group.position,
    pelvis = Math.max(0, figure.body.jointNames.indexOf('pelvis'))
  const axis = new Vector3().fromArray(frame.joints, 3 * pelvis).add(offset)
  let top = 0
  for (let i = 1; i < frame.positions.length; i += 3) top = Math.max(top, frame.positions[i]!)
  const turned = Math.min(Math.abs(forward.x), Math.abs(forward.z))
  return {
    width,
    height,
    levels: levelsOf(frame),
    top,
    widths: turned < 0.05,
    pixel: (across, up) => {
      const at = new Vector3(axis.x, offset.y + up, axis.z).addScaledVector(right, across).project(camera)
      return [((at.x + 1) / 2) * width, ((1 - at.y) / 2) * height]
    },
  }
}
