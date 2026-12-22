// A drag draws its steps without fitting clothes and hair. What it leaves behind has to be what the same
// edits leave without the shortcut, bit for bit: the state, the picture and the export.
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {beforeAll, test} from 'vite-plus/test'
import type {State} from '../../src/journal.ts'
import {summarizeGlb} from '../../../../scripts/golden/formats.ts'
import {startServices} from '../support/daemon.ts'
import {missingRequirement} from '../support/live.ts'

let skip: string | false = false
beforeAll(async () => {
  skip = await missingRequirement()
}, 600_000)

const hash = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex')
const picture = {view: 'front', crop: 'full', width: 384, height: 512, transparent: false} as const

// Between them: hair on locks and on strands, sewn and stretch garments, layers, and shoes.
const outfits: ReadonlyArray<
  readonly [name: string, hair: string, clothing: ReadonlyArray<readonly [string, object]>]
> = [
  ['a complete look', 'waves', [['clothing.look', {look: 'heather'}]]],
  [
    'separate garments',
    'Hair_S_Casual',
    [
      ['clothing.add', {garment: 'knitCrew'}],
      ['clothing.add', {garment: 'cutoff'}],
      ['clothing.add', {garment: 'boots'}],
      ['clothing.add', {garment: 'choker'}],
    ],
  ],
]

test.for(outfits)(
  'a drag in %s ends in the same state, picture and GLB as its edits one by one',
  async ([, hair, clothing], t) => {
    if (skip) return t.skip(skip)
    const engine = await startServices()
    const {run} = engine
    try {
      // Garments get random ids, so both start from one saved state.
      let start: State | undefined
      const make = async (live: boolean) => {
        const session = engine.session({
          meta: {name: live ? 'live' : 'plain', preset: 'asian', createdAt: new Date().toISOString()},
        })
        await run(session.openPage('asian'))
        if (start === undefined) {
          await run(session.runCommand('hair.set', {style: hair}))
          for (const [command, input] of clothing) await run(session.runCommand(command, input))
          start = await run(session.readState)
        }
        await run(session.restoreState(start))
        await run(session.renderStill({...picture, format: 'png'}))
        const frames: Array<{settling: boolean; hash: string}> = []
        const drag = async (control: string, values: ReadonlyArray<number>) => {
          for (const value of values) {
            await run(session.runCommand('body.set', {values: {[control]: value}}, {live}))
            const frame = await run(session.renderStill({...picture, format: 'jpeg', settle: false, live}))
            frames.push({settling: Boolean(frame.settling), hash: hash(frame.image.bytes)})
          }
        }
        const result = async () => {
          const state = await run(session.readState)
          const {image} = await run(session.renderStill({...picture, format: 'png'}))
          const glb = await run(session.exportFile('glb', 512))
          return {state, png: hash(image.bytes), glb: summarizeGlb(glb.bytes)}
        }
        await drag('waist', [66, 69, 72])
        const first = await result()
        await drag('height', [165, 168, 162])
        await drag('waist', [70, 66])
        return {first, second: await result(), frames, close: session.close}
      }
      const plain = await make(false)
      await run(plain.close)
      const live = await make(true)
      await run(live.close)

      assert.ok(
        live.frames.every(frame => frame.settling),
        'a frame of a drag says that a better one follows',
      )
      assert.equal(new Set(live.frames.map(frame => frame.hash)).size, live.frames.length, 'every step shows')
      for (const at of ['first', 'second'] as const) {
        assert.deepEqual(live[at].state, plain[at].state)
        assert.equal(live[at].png, plain[at].png, `${at} picture`)
        // Not the bytes: a GLB carries ids that are new in every export.
        assert.deepEqual(live[at].glb, plain[at].glb, `${at} GLB`)
      }
      assert.notEqual(plain.first.png, plain.second.png)
    } finally {
      await engine.stop()
    }
  },
)

test('a sewn pattern is fitted at every step, since its cut follows from the one before', async t => {
  if (skip) return t.skip(skip)
  const engine = await startServices()
  const {run} = engine
  try {
    const session = engine.session({meta: {name: 'sewn', preset: 'asian', createdAt: new Date().toISOString()}})
    await run(session.openPage('asian'))
    const settling = async (waist: number) => {
      await run(session.runCommand('body.set', {values: {waist}}, {live: true}))
      const frame = await run(session.renderStill({...picture, format: 'jpeg', settle: false, live: true}))
      return Boolean(frame.settling)
    }
    assert.equal(await settling(66), true)
    await run(session.runCommand('clothing.add', {garment: 'pleats'}))
    assert.equal(await settling(68), false)
  } finally {
    await engine.stop()
  }
})
