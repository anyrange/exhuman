// Pictures people give to agents. The daemon keeps its own copy, so that a recreation goes on when the
// original is moved, and names it by its content.
import {createHash} from 'node:crypto'
import {mkdir, readFile, writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import {InvalidInput} from '@exhuman/contracts'
import * as Effect from 'effect/Effect'
import {paths} from '../paths.ts'

/** What the models take: 5 MB once it is written as base64. */
export const MAX_PICTURE_BYTES = 3.5 * 1024 * 1024

/** By the first bytes: a name can say anything. */
export const pictureType = (bytes: Uint8Array): 'png' | 'jpg' | 'webp' | undefined => {
  const text = (from: number, to: number) => String.fromCharCode(...bytes.subarray(from, to))
  if (bytes[0] === 0x89 && text(1, 4) === 'PNG') return 'png'
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'jpg'
  return text(0, 4) === 'RIFF' && text(8, 12) === 'WEBP' ? 'webp' : undefined
}

export const folder = () => join(paths().agents, 'pictures')

/** Keeps a picture, and gives the path of the copy. `name` is what an error calls it. */
export const keepPicture = Effect.fn('keepPicture')(function* (bytes: Uint8Array, name = 'The picture') {
  const type = pictureType(bytes)
  if (type === undefined)
    return yield* new InvalidInput({reason: `${name} is not a PNG, JPEG or WebP picture.`, hint: 'Convert it first.'})
  if (bytes.length > MAX_PICTURE_BYTES)
    return yield* new InvalidInput({
      reason: `${name} has ${(bytes.length / 1024 / 1024).toFixed(1)} MB; agents take pictures up to 3.5 MB.`,
      hint: 'Save it as a JPEG, or make it smaller: 2000 px on the long side is plenty.',
    })
  const path = join(folder(), `${createHash('sha256').update(bytes).digest('hex').slice(0, 32)}.${type}`)
  yield* Effect.tryPromise({
    try: async () => {
      await mkdir(folder(), {recursive: true, mode: 0o700})
      await writeFile(path, bytes, {mode: 0o600})
    },
    catch: () => new InvalidInput({reason: `Cannot keep ${name}.`, hint: 'Free some disk space.'}),
  })
  return path
})

export const keepFile = Effect.fn('keepFile')(function* (path: string) {
  const bytes = yield* Effect.tryPromise({
    try: () => readFile(path),
    catch: () =>
      new InvalidInput({
        reason: `Cannot read the picture ${path}.`,
        hint: 'Pass the path of a PNG, JPEG or WebP file.',
      }),
  })
  return yield* keepPicture(bytes, path)
})
