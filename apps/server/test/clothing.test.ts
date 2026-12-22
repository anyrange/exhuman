// Regression tests for clothing command normalization (no assets, Chrome or daemon needed).
import assert from 'node:assert/strict'
import * as Effect from 'effect/Effect'
import {describe, it} from 'vite-plus/test'
import {clothingHandlers, normalizeFitStatus} from '../src/commands/clothing.ts'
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

describe('normalizeFitStatus', () => {
  it('translates engine NeDO rest-fit failure into a truthful settling-unavailable status when visible', () => {
    assert.equal(normalizeFitStatus('Fit unavailable', true), 'Settling unavailable')
    assert.equal(normalizeFitStatus('Companion', true), 'Settling unavailable')
    assert.equal(normalizeFitStatus('Settling unavailable', true), 'Settling unavailable')
  })

  it('clears stale rest-queue settling states on hidden garments', () => {
    assert.equal(normalizeFitStatus('Fit unavailable', false), null)
    assert.equal(normalizeFitStatus('Companion', false), null)
    assert.equal(normalizeFitStatus('Settling unavailable', false), null)
    assert.equal(normalizeFitStatus('Waiting', false), null)
    assert.equal(normalizeFitStatus('Settling…', false), null)
  })

  it('preserves truthful active and explicit statuses', () => {
    assert.equal(normalizeFitStatus('Settled', true), 'Settled')
    assert.equal(normalizeFitStatus('Pinned', true), 'Pinned')
    assert.equal(normalizeFitStatus('Waiting', true), 'Waiting')
    assert.equal(normalizeFitStatus('Settling…', true), 'Settling…')
    assert.equal(normalizeFitStatus('Settled', false), 'Settled')
    assert.equal(normalizeFitStatus('Pinned', false), 'Pinned')
    assert.equal(normalizeFitStatus(null, true), null)
    assert.equal(normalizeFitStatus(undefined, true), null)
    assert.equal(normalizeFitStatus('', true), null)
  })
})

describe('clothing.list', () => {
  it('normalizes fit status per garment visibility and global clothing visibility', async () => {
    const raw = {
      shown: true,
      items: [
        {id: 'knit', name: 'Slouch knit', type: 'knitCrew', visible: true, fit: 'Fit unavailable'},
        {id: 'hoodie', name: 'Washed hoodie', type: 'hoodie', visible: false, fit: 'Waiting'},
        {id: 'sweater', name: 'Foldover sweater', type: 'sweater', visible: false, fit: 'Fit unavailable'},
        {id: 'pleats', name: 'Pleated skirt', type: 'skirt', visible: true, fit: 'Pinned'},
        {id: 'sandTop', name: 'Sand crop top', type: 'sandTop', visible: true, fit: null},
      ],
    }
    const result = await runList(raw, {regions: true})
    assert.deepEqual(
      result.items.map(item => [item.id, item.fit]),
      [
        ['knit', 'Settling unavailable'],
        ['hoodie', null],
        ['sweater', null],
        ['pleats', 'Pinned'],
        ['sandTop', null],
      ],
    )
    assert.ok(result.fitRanges && 'ease' in result.fitRanges)

    const hiddenAll = await runList({...raw, shown: false})
    assert.deepEqual(
      hiddenAll.items.map(item => [item.id, item.fit]),
      [
        ['knit', null],
        ['hoodie', null],
        ['sweater', null],
        ['pleats', 'Pinned'],
        ['sandTop', null],
      ],
    )
    assert.equal(hiddenAll.fitRanges, undefined)
  })
})
