// Animation clips: the page plays them, the daemon announces it. Playback is view state, so no journal
// step does.
import {InvalidInput} from '@exhuman/contracts'
import * as Effect from 'effect/Effect'
import {readFile, stat} from 'node:fs/promises'
import * as Files from '../services/Files.ts'
import type {SessionHandlers} from './handler.ts'

const MAX_CLIP_BYTES = 100 * 2 ** 20

/** The bytes of a clip file, for the page, which has no access to the disk. */
const readClip = Effect.fn('pose.readClip')(function* (file: string, cwd: string | undefined) {
  const path = Files.absolute(file, cwd)
  if (!/\.(glb|fbx)$/i.test(path))
    return yield* new InvalidInput({
      reason: `${path} is not a .glb or .fbx file.`,
      hint: 'exh animation.import dance.fbx',
    })
  const size = yield* Effect.tryPromise({
    try: async () => (await stat(path)).size,
    catch: () => new InvalidInput({reason: `Cannot read ${path}.`, hint: 'Pass the path of a .glb or .fbx file.'}),
  })
  if (size > MAX_CLIP_BYTES)
    return yield* new InvalidInput({
      reason: `${path} is larger than 100 MB.`,
      hint: 'Export the skeleton with its animation only, without textures.',
    })
  const bytes = yield* Effect.tryPromise({
    try: () => readFile(path),
    catch: () => new InvalidInput({reason: `Cannot read ${path}.`, hint: 'Pass the path of a .glb or .fbx file.'}),
  })
  return bytes.toString('base64')
})

export const poseHandlers: SessionHandlers = {
  'animation.import': ({cwd, engine}, input) =>
    Effect.gen(function* () {
      const base64 = yield* readClip(input.file, cwd)
      return yield* engine({...input, base64})
    }),
  'animation.play': ({engine, session}, input) =>
    Effect.gen(function* () {
      const result = yield* engine(input)
      const {clip: id, time, playing} = result
      session.emit('playback.changed', {clip: {id, time, playing}})
      return result
    }),
  'animation.stop': ({engine, session}, input) =>
    Effect.gen(function* () {
      const result = yield* engine(input)
      session.emit('playback.changed', {clip: null})
      return result
    }),
}
