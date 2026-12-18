import {describe, expect, it} from '@effect/vitest'
import {parseSignInLink} from './signIn'

describe('sign-in links', () => {
  it('reads the code and the session to open', () => {
    expect(parseSignInLink('#login=abc&session=hero')).toEqual({code: 'abc', session: 'hero'})
    expect(parseSignInLink('#login=abc')).toEqual({code: 'abc', session: undefined})
    expect(parseSignInLink('#login=a-_b&session=my%20one')).toEqual({code: 'a-_b', session: 'my one'})
  })

  it('leaves every other fragment alone', () => {
    expect(parseSignInLink('')).toBeUndefined()
    expect(parseSignInLink('#session=hero')).toBeUndefined()
  })
})
