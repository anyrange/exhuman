// match: reads the reference pictures and writes the comparison; the engine page does the fitting.
import {EngineFailure, EPIC_NOTICE_SHORT, InvalidInput, type CommandInputDecoded} from '@exhuman/contracts'
import * as Effect from 'effect/Effect'
import {readFile} from 'node:fs/promises'
import {basename} from 'node:path'
import type {SessionHandlers} from '../commands/handler.ts'
import * as Files from '../services/Files.ts'

type Area = readonly [number, number, number, number]

export interface PictureSpec {
  readonly path: string
  readonly view?: string | undefined
  readonly area?: Area | undefined
}

/** `sheet.png@0.4,0,0.2,1` is a part of sheet.png. */
export function parsePicture(text: string): {readonly path: string; readonly area?: Area} | {readonly bad: string} {
  const found = /^(.+)@([\d.]+),([\d.]+),([\d.]+),([\d.]+)$/.exec(text)
  if (!found) return {path: text}
  const [left, top, width, height] = found.slice(2).map(Number) as [number, number, number, number]
  if (
    ![left, top, width, height].every(Number.isFinite) ||
    width <= 0 ||
    height <= 0 ||
    left + width > 1.001 ||
    top + height > 1.001
  )
    return {bad: text.slice(text.lastIndexOf('@') + 1)}
  return {path: found[1]!, area: [left, top, width, height]}
}

const NAMED = ['front', 'side', 'left', 'right', 'back', 'face'] as const

/** The pictures of a call, in the order they are given, with what the caller says about them. */
export function picturesOf(input: CommandInputDecoded<'match'>): PictureSpec[] | {readonly bad: string} {
  const out: PictureSpec[] = []
  const add = (text: string, view: string | undefined, area?: Area) => {
    const parsed = parsePicture(text)
    if ('bad' in parsed) return parsed
    out.push({path: parsed.path, area: area ?? parsed.area, view})
    return undefined
  }
  if (input.reference !== undefined) {
    const bad = add(input.reference, input.view, input.area)
    if (bad) return bad
  }
  for (const view of NAMED) {
    const text = input[view]
    const bad = text === undefined ? undefined : add(text, view)
    if (bad) return bad
  }
  return out
}

const stamp = () => new Date().toISOString().replace(/[-:]/g, '').replace(/\..*/, '').replace('T', '-')

/** The page renders whole figures in this shape. */
const VIEWPORT = [750, 1000] as const

export const matchHandlers: SessionHandlers = {
  match: ({session, cwd, engine}, input) =>
    Effect.gen(function* () {
      const started = Date.now()
      const specs = picturesOf(input)
      if ('bad' in specs)
        return yield* new InvalidInput({
          reason: `"@${specs.bad}" is not a part of a picture.`,
          hint: 'Give left,top,width,height as fractions of the picture, e.g. sheet.png@0,0,0.25,1.',
        })
      if (!specs.length)
        return yield* new InvalidInput({
          reason: 'There is no picture to match.',
          hint: 'exh match turnaround.png face.png, or name the view: exh match --front a.png --side b.png.',
        })
      const pictures = yield* Effect.forEach(specs, spec =>
        Effect.gen(function* () {
          const source = Files.absolute(spec.path, cwd)
          const bytes = yield* Effect.tryPromise({
            try: () => readFile(source),
            catch: () =>
              new InvalidInput({
                reason: `Cannot read the picture ${source}.`,
                hint: 'Pass the path of a PNG, JPEG or WebP file.',
              }),
          })
          return {
            name: basename(source),
            base64: bytes.toString('base64'),
            ...(spec.view !== undefined ? {view: spec.view} : {}),
            ...(spec.area !== undefined ? {area: spec.area} : {}),
          }
        }),
      )
      yield* session.setViewport(...VIEWPORT)
      const {rounds, only, height} = input
      const {imageBase64, ...found} = yield* engine({pictures, rounds, only, height})
      if (typeof imageBase64 !== 'string')
        return yield* new EngineFailure({reason: 'The match drew no comparison.', stage: 'render', command: 'match'})
      const files = yield* Files.Files
      const path = files.targetPath({
        kind: 'renders',
        session: session.name,
        out: input.out,
        cwd,
        fallback: `${stamp()}-match.png`,
      })
      yield* files.write(path, Buffer.from(imageBase64, 'base64'))
      session.emit('render', {path, view: 'match'})
      return {
        path,
        ...found,
        seconds: Math.round((Date.now() - started) / 100) / 10,
        notice: EPIC_NOTICE_SHORT,
        imageBase64,
      }
    }),
}
