// Generic state access.
import {NotFound} from '@exhuman/contracts'
import * as Effect from 'effect/Effect'
import {prune, readPath, stateHash} from '../journal.ts'
import type {SessionHandlers} from './handler.ts'

export const stateHandlers: SessionHandlers = {
  'state.get': ({session}, input) =>
    Effect.gen(function* () {
      const state = yield* session.readState
      const value = readPath(state, input.path)
      if (value === undefined && input.path)
        return yield* new NotFound({
          resource: 'statePath',
          id: input.path,
          hint: 'Use `state.get --keys true` on the parent path.',
        })
      const shown = input.keys && value && typeof value === 'object' ? Object.keys(value) : prune(value, input.depth)
      return {path: input.path ?? '$', value: shown, stateHash: stateHash(state)}
    }),
}
