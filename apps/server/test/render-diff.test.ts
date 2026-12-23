// `render.diff` moves the character through two states. It has to end in the state it began with.
import type {EncodedImage} from '@exhuman/contracts'
import * as Effect from 'effect/Effect'
import {expect, test} from 'vite-plus/test'
import {diffHandlers} from '../src/commands/diff.ts'
import {Journal, type State} from '../src/journal.ts'
import * as Files from '../src/services/Files.ts'
import type {LiveSession} from '../src/services/LiveSession.ts'

const image: EncodedImage = {format: 'png', width: 1, height: 1, bytes: new Uint8Array(1)}
const states: State[] = ['none', 'bob', 'lob'].map(hair => ({look: {hair}}))

function fake({failOn}: {failOn?: string} = {}) {
  const journal = new Journal()
  journal.snapshot('start', states[0]!)
  journal.record('hair.set', {}, states[0]!, states[1]!)
  journal.record('hair.set', {}, states[1]!, states[2]!)
  let shown = states[2]!
  const drawn: string[] = [],
    labels: unknown[] = []
  const session = {
    name: 'hero',
    journal,
    emit: () => {},
    setViewport: () => Effect.void,
    readState: Effect.sync(() => shown),
    restoreState: (state: State) => Effect.sync(() => void (shown = state)),
    renderStill: ({camera}: {camera?: unknown}) =>
      Effect.suspend(() => {
        const hair = (shown.look as {hair: string}).hair
        drawn.push(camera ? `${hair} again` : hair)
        return hair === failOn
          ? Effect.fail(new Error('lost the GPU'))
          : Effect.succeed({image, camera: {position: [0, 1, 3], target: [0, 1, 0], crop: 'full', side: 'both'}})
      }),
    renderDiff: (request: {labels: unknown}) => {
      labels.push(request.labels)
      return Effect.succeed({image, changedPercent: 1, areas: []})
    },
  } as unknown as LiveSession
  const files = {targetPath: () => '/dev/null', write: () => Effect.void} as unknown as Files.Files['Service']
  const diff = (input: {a: string; b?: string}) =>
    Effect.runPromise(
      diffHandlers['render.diff']!(
        {session, client: 'test', engine: () => Effect.die('unused'), call: () => Effect.die('unused')},
        {view: 'front', width: 480, height: 640, ...input},
      ).pipe(Effect.provideService(Files.Files, files)) as Effect.Effect<{diff: unknown}, unknown>,
    )
  return {diff, drawn, labels, shown: () => shown, journal}
}

test('both states are drawn through the camera of the second, and the session goes back', async () => {
  const {diff, drawn, labels, shown, journal} = fake()
  const {diff: changed} = await diff({a: 'start'})
  expect(changed).toEqual([{path: 'look.hair', from: 'none', to: 'lob'}])
  await diff({a: '0', b: '1'})
  expect(drawn).toEqual(['lob', 'none again', 'bob', 'none again'])
  expect(labels).toEqual([
    ['start', 'now'],
    ['revision 0', 'revision 1'],
  ])
  expect(shown()).toBe(states[2])
  expect(journal.revision).toBe(2)
})

test('it goes back also when a render fails', async () => {
  const {diff, shown} = fake({failOn: 'none'})
  await expect(diff({a: 'start'})).rejects.toThrow('lost the GPU')
  expect(shown()).toBe(states[2])
})

test('states that are gone are named with the way to find others', async () => {
  const {diff, drawn} = fake()
  await expect(diff({a: 'stat'})).rejects.toThrow('No snapshot "stat"')
  await expect(diff({a: '7'})).rejects.toThrow('Revision 7')
  expect(drawn).toEqual([])
})
