// What a section takes from pictures of a person: the complexion, the shape of the face.
import * as Effect from 'effect/Effect'
import {readFile} from 'node:fs/promises'
import {parsePicture, sha256Of} from '../../match/index.ts'
import {absolute} from '../../services/Files.ts'
import {changeLine} from '../changes.ts'
import {isPlain, type Issues} from './check.ts'
import type {Edit, Reader} from './section.ts'

interface PhotoOf {
  readonly command: string
  /** Where a script says it. */
  readonly path: string
}
export const SKIN_PHOTO: PhotoOf = {command: 'skin.photo', path: 'skin.photo'}
export const FACE_PHOTO: PhotoOf = {command: 'face.likeness', path: 'face.photo'}

export interface Photo {
  readonly from: ReadonlyArray<{readonly picture: string; readonly sha256: string}>
  readonly strength: number
}

/** `'face.png'`, or `{pictures: ['face.png', 'left.png'], strength: 80}`. */
const readPhoto = (issues: Issues, {path}: PhotoOf, value: unknown) => {
  if (value === null || value === 'none') return {pictures: [], strength: 0}
  const {pictures, strength = 100} = (isPlain(value) ? value : {pictures: value}) as Record<string, unknown>
  const list = Array.isArray(pictures) ? pictures : [pictures]
  if (
    list.length >= 1 &&
    list.length <= 4 &&
    list.every((item): item is string => typeof item === 'string' && item !== '') &&
    typeof strength === 'number' &&
    strength >= 0 &&
    strength <= 100
  )
    return {pictures: list, strength}
  issues.add(path, "expected 'face.png', {pictures: ['face.png'], strength: 0..100} or 'none'")
  return undefined
}

const AREA = /@[\d.]+,[\d.]+,[\d.]+,[\d.]+$/

/** Whether it was read from this picture, as the file is now. One that is gone still counts. */
const isFrom = (picture: string, cwd: string | undefined, from: Photo['from'][number]) =>
  Effect.promise(async () => {
    const parsed = parsePicture(picture)
    if ('bad' in parsed) return false
    const path = absolute(parsed.path, cwd),
      part = parsed.area ? `@${parsed.area.join()}` : ''
    const bytes = await readFile(path).catch(() => undefined)
    if (bytes === undefined) return from.picture === path + part
    // One file may have several paths.
    return sha256Of(bytes) === from.sha256 && (part ? from.picture.endsWith(part) : !AREA.test(from.picture))
  })

export const planPhoto = Effect.fnUntraced(function* (
  {issues, cwd}: Reader,
  of: PhotoOf,
  value: unknown,
  now: Photo | undefined,
) {
  const wanted = readPhoto(issues, of, value)
  if (wanted === undefined) return []
  const {pictures, strength} = wanted
  const edit = (input: Readonly<Record<string, unknown>>, change: string): ReadonlyArray<Edit> => [
    {command: of.command, input, changes: [change], path: of.path},
  ]
  if (!pictures.length) return now ? edit({picture: 'none'}, changeLine(of.path, now.from.length, 'none')) : []
  const there =
    now !== undefined &&
    now.from.length === pictures.length &&
    (yield* Effect.forEach(pictures, (picture, i) => isFrom(picture, cwd, now.from[i]!))).every(Boolean)
  if (there)
    return now.strength === strength ? [] : edit({strength}, changeLine(`${of.path}.strength`, now.strength, strength))
  const [picture, ...also] = pictures
  return edit({picture, ...(also.length ? {also} : {}), strength}, changeLine(of.path, null, pictures.join(', ')))
})

export const toldPhoto = ({from, strength}: Photo) => {
  const pictures = from.map(({picture}) => picture)
  return pictures.length === 1 && strength === 100 ? pictures[0] : {pictures, strength}
}
