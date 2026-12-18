import {describe, expect, it} from '@effect/vitest'
import * as Effect from 'effect/Effect'
import {asJson, requestFor} from './commands'

describe('command requests', () => {
  it.effect('leave out keys that are undefined, as JSON over HTTP did', () =>
    Effect.gen(function* () {
      const request = yield* requestFor(
        'body.set',
        {values: {waist: 70, hip: undefined}, pin: undefined, keys: [1, undefined]},
        {client: 'web.test', session: 'hero'},
      )
      expect(request.input).toEqual({values: {waist: 70}, keys: [1, null]})
    }),
  )

  it('keep everything else as it is', () => {
    const bytes = new Uint8Array([1, 2])
    expect(asJson({a: null, b: false, c: 0, d: '', e: [], f: {g: [{h: 1}]}, bytes})).toEqual({
      a: null,
      b: false,
      c: 0,
      d: '',
      e: [],
      f: {g: [{h: 1}]},
      bytes,
    })
    expect(asJson(undefined)).toBeUndefined()
  })
})
