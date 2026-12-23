// clothing.list: the page's garment list, with the ranges of the fit keys.
import {FIT_RANGES} from '@exhuman/contracts'
import * as Effect from 'effect/Effect'
import type {SessionHandlers} from './handler.ts'

export const clothingHandlers: SessionHandlers = {
  'clothing.list': ({engine}, input) =>
    Effect.map(engine(input), (list: object) => ({...list, ...(input.regions ? {fitRanges: FIT_RANGES} : {})})),
}
