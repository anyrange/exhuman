// The declared character: one object in, the edits that are still missing out.
import * as Effect from 'effect/Effect'
import {declare, describeCharacter} from '../script/character/declare.ts'
import {characterSource} from '../script/character/source.ts'
import * as Files from '../services/Files.ts'
import type {SessionHandlers} from './handler.ts'

export const characterHandlers: SessionHandlers = {
  character: (caller, input) => declare(caller, input.character),
  'character.get': (caller, input) =>
    Effect.gen(function* () {
      const {character, notes} = yield* describeCharacter(caller, input.sections)
      const said = notes.length ? {notes} : {}
      if (input.out === undefined) return {character, ...said}
      const path = Files.absolute(input.out, caller.cwd)
      yield* (yield* Files.Files).write(path, characterSource(character))
      return {path, ...said}
    }),
}
