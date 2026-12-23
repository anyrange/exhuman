import {describe, expect, it} from '@effect/vitest'
import {encodingsOf, fitWithin, MAX_SIDE} from './pictureSize'

describe('picture sizes', () => {
  it('fits the long side and keeps the proportions', () => {
    expect(fitWithin({width: 4032, height: 3024}, 2048)).toEqual({width: 2048, height: 1536})
    expect(fitWithin({width: 3024, height: 4032}, 2048)).toEqual({width: 1536, height: 2048})
    expect(fitWithin({width: 9000, height: 2}, 2048)).toEqual({width: 2048, height: 1})
  })

  it('never makes a small picture larger', () => {
    expect(fitWithin({width: 300, height: 200}, 2048)).toEqual({width: 300, height: 200})
  })

  it('keeps a PNG exact when it can, and makes a photograph a JPEG', () => {
    expect(encodingsOf('image/png', {width: 800, height: 600})[0]).toEqual({type: 'image/png', width: 800, height: 600})
    expect(encodingsOf('image/heic', {width: 800, height: 600}).every(({type}) => type === 'image/jpeg')).toBe(true)
  })

  it('gets smaller with every way it tries', () => {
    const ways = encodingsOf('image/jpeg', {width: 6000, height: 4000})
    expect(ways[0]).toMatchObject({width: MAX_SIDE, quality: 0.92})
    expect(ways.at(-1)).toMatchObject({width: MAX_SIDE / 2})
  })
})
