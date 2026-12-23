// Tests of the daemon's part of the clothing commands (no assets, Chrome or daemon needed).
import assert from 'node:assert/strict'
import * as Effect from 'effect/Effect'
import {describe, it} from 'vite-plus/test'
import {clothingHandlers} from '../src/commands/clothing.ts'
import type {SessionCaller} from '../src/commands/handler.ts'

const runList = (
  pageResult: {shown: boolean; items: Array<Record<string, unknown>>},
  input: {regions: boolean} = {regions: false},
) => {
  // The handler only asks the engine.
  const caller = {engine: () => Effect.succeed(pageResult)} as unknown as SessionCaller
  const listed = clothingHandlers['clothing.list']!(caller, input) as Effect.Effect<unknown>
  return Effect.runPromise(listed) as Promise<{
    shown: boolean
    items: Array<{id: string; fit: string | null; visible: boolean}>
    fitRanges?: Record<string, [number, number]>
  }>
}

describe('clothing.list', () => {
  const page = {shown: true, items: [{id: 'knit', type: 'knitCrew', visible: true, fit: 'Outdated'}]}

  it('passes on what the engine says of each fit', async () => {
    const list = await runList(page)
    assert.deepEqual(list, page)
  })

  it('adds the ranges of the fit keys when asked for the regions', async () => {
    const {fitRanges} = await runList(page, {regions: true})
    assert.ok(fitRanges && 'ease' in fitRanges)
  })
})
