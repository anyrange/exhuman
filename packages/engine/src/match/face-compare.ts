// face.compare: the character's face beside the people in some pictures, seen from where each picture was
// taken, and how far every feature is off. Changes nothing.
import {InvalidInput} from '@exhuman/contracts'
import {character, round} from '../commands/controls.ts'
import type {EngineApi} from '../host/page-api.ts'
import {cameraOf, view} from './face.ts'
import {seeLikeness, similarity, through, type SeenFace} from './likeness.ts'
import {project} from './project.ts'
import {readPictures, type PictureInput} from './references.ts'
import {canvasOf, HEAD_VERTICES, shoot} from './stage.ts'

/** Metres that a panel shows: a whole head with its hair. */
const SHOWS = 0.4
/** How far the middle of a head with hair lies above the middle of the face. */
const ABOVE = 0.035
/** Rendered larger than this, a picture is no sharper than the skin. */
const LARGEST = 2400

export interface CompareRequest {
  readonly pictures: ReadonlyArray<PictureInput>
  readonly height: number
}

export async function compareFace(h: EngineApi, {pictures, height}: CompareRequest) {
  const {people} = await readPictures(pictures)
  await h.finishLive()
  const seen = await seeLikeness(h, people)
  if (!seen)
    throw new InvalidInput({
      reason: 'No picture shows a face that can be compared.',
      hint: 'Use a sharp portrait from the front or three quarters, at least 400 pixels wide. A profile helps only beside one.',
    })
  const panels: HTMLCanvasElement[] = []
  for (const face of seen.faces) panels.push(...(await panelsOf(h, face, seen.center, height)))
  return {
    imageBase64: sheetOf(panels, height),
    off: Object.fromEntries(
      seen.faces.map(({name, off}) => [
        name,
        Object.fromEntries(Object.entries(off).map(([k, v]) => [k, round(v, 2)])),
      ]),
    ),
    mean: round(seen.mean, 3),
  }
}

/** The person and the character, both `SHOWS` metres high. */
async function panelsOf(
  h: EngineApi,
  {person, camera}: SeenFace,
  center: readonly [number, number, number],
  size: number,
): Promise<[HTMLCanvasElement, HTMLCanvasElement]> {
  const place = view(camera, center),
    k = size / (SHOWS * camera[3]!),
    [x, y] = place(center[0], center[1] + ABOVE, center[2])
  const draw = (canvas: HTMLCanvasElement, a: number, b: number, dx: number, dy: number) => {
    const {canvas: out, g} = canvasOf(size, size)
    g.fillStyle = `rgb(${person.backdrop.map(Math.round).join()})`
    g.fillRect(0, 0, size, size)
    g.setTransform(a, b, -b, a, dx, dy)
    g.drawImage(canvas, 0, 0)
    return out
  }
  const [left, top] = [size / 2 - k * x, size / 2 - k * y]

  // The stage shows about half as many metres as it is away; from nearer the head would not fit.
  const from = cameraOf(camera),
    orbit = {...from, distance: Math.max(1.2, from.distance), target: center}
  const tall = Math.min(LARGEST, Math.round((size * 0.56 * orbit.distance) / SHOWS))
  const shot = await shoot(h, orbit, tall, tall)
  const {positions} = character(h).model
  const drawn = project(positions, orbit, shot.placement, undefined, HEAD_VERTICES)
  const some = Array.from({length: 60}, (_, i) => i * Math.floor(HEAD_VERTICES / 60))
  const [a, b, dx, dy] = similarity(
    some.map(v => [drawn[3 * v]!, drawn[3 * v + 1]!] as const),
    some.map(v => through([k, 0, left, top], place(positions[3 * v]!, positions[3 * v + 1]!, positions[3 * v + 2]!))),
  )
  return [draw(person.canvas, k, 0, left, top), draw(shot.canvas, a, b, dx, dy)]
}

/** The first pair at full size, the others below it at half. */
function sheetOf(panels: ReadonlyArray<HTMLCanvasElement>, size: number): string {
  const half = size / 2,
    {canvas, g} = canvasOf(2 * size, size + half * Math.ceil((panels.length - 2) / 4))
  g.fillStyle = '#c9ccce'
  g.fillRect(0, 0, canvas.width, canvas.height)
  for (const [i, panel] of panels.entries())
    if (i < 2) g.drawImage(panel, i * size, 0)
    else g.drawImage(panel, ((i - 2) % 4) * half, size + Math.floor((i - 2) / 4) * half, half, half)
  return canvas.toDataURL('image/png').split(',')[1]!
}
