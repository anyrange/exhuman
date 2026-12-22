// Generic state access.
import {ExhError} from '../errors.ts'
import {prune, readPath, stateHash} from '../journal.ts'
import type {Handlers} from './handler.ts'

export const stateHandlers: Handlers = {
  async 'state.get'(env, input) {
    const state = await env.session.readState()
    const value = readPath(state, input.path)
    if (value === undefined && input.path)
      throw new ExhError(
        'not_found',
        `No value at "${input.path}".`,
        'Use `state.get --keys true` on the parent path.',
        undefined,
        {kind: 'missing', resource: 'statePath', id: input.path},
      )
    const out = input.keys && value && typeof value === 'object' ? Object.keys(value) : prune(value, input.depth)
    return {path: input.path ?? '$', value: out, stateHash: stateHash(state)}
  },
}
