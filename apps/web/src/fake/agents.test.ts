import {assert, describe, it} from '@effect/vitest'
import type {Recreation} from '@exhuman/contracts'
import * as Effect from 'effect/Effect'
import * as Stream from 'effect/Stream'
import {foldWatch, isWorking, saidAfter, type Timeline} from '~/components/agent/conversation'
import {invoke} from '~/rpc/commands'
import {ExhClient} from '~/rpc/ExhClient'
import * as FrameRenderer from './FrameRenderer'
import {layerClient} from './layer'

const layer = () =>
  layerClient({latency: 0, pace: 1, sessions: [{name: 'hero', preset: 'asian'}]}, FrameRenderer.layerStub)
const web = {client: 'web.test', session: 'hero'}

/** The conversation as the page folds it, once it is quiet. */
const watched = Effect.fnUntraced(function* (thread: string) {
  const client = yield* ExhClient
  const last = yield* client['Agent.Watch']({thread}).pipe(
    Stream.scan((): Timeline | undefined => undefined, foldWatch),
    Stream.takeUntil(timeline => timeline !== undefined && timeline.runs.length > 0 && !isWorking(timeline)),
    Stream.runLast,
  )
  return last._tag === 'Some' ? last.value : undefined
})

const until = Effect.fnUntraced(function* (thread: string, wanted: Recreation['state']) {
  for (;;) {
    const {output} = yield* invoke('recreate.status', {thread}, web)
    if (output.state === wanted) return output
    assert.notInclude(['done', 'failed', 'stopped'], output.state)
    yield* Effect.sleep(5)
  }
})

const given = {pictures: ['/fake/agents/pictures/a.jpg']}

describe('the scripted agents of the fake daemon', () => {
  it.live('hold a conversation that the page can fold', () =>
    Effect.gen(function* () {
      const {output} = yield* invoke('agent.send', {text: 'A slimmer waist'}, web)
      const timeline = yield* watched(output.thread)
      const turn = timeline?.runs[0]
      assert.strictEqual(turn?.state, 'succeeded')
      assert.includeMembers(
        (turn?.items ?? []).map(item => item.kind),
        ['reasoning', 'tool', 'message'],
      )
      const list = yield* invoke('agent.list', {}, web)
      assert.deepStrictEqual(
        list.output.talks.map(({title, running}) => [title, running]),
        [['A slimmer waist', false]],
      )
      yield* invoke('agent.forget', {thread: output.thread}, web)
      assert.lengthOf((yield* invoke('agent.list', {}, web)).output.talks, 0)
    }).pipe(Effect.provide(layer())),
  )

  it.live(
    'recreate a person, part by part',
    () =>
      Effect.gen(function* () {
        const {output} = yield* invoke('recreate', given, web)
        const done = yield* until(output.thread, 'done')
        assert.deepStrictEqual(
          done.stages.map(({state}) => state),
          ['done', 'done', 'done', 'done', 'done'],
        )
        // The third try at the face is worse than the second.
        assert.strictEqual(done.stages[1]?.kept, 2)
        assert.isDefined(done.project)
        assert.isDefined(done.sheet)
        // The chat goes on with the maker, and leaves out the work it was given before.
        yield* invoke('agent.send', {thread: output.thread, text: 'A longer coat'}, web)
        const job = yield* watched(output.thread)
        const made = yield* watched(done.maker ?? '')
        assert.isAbove(made?.runs.length ?? 0, 5)
        assert.deepStrictEqual(
          saidAfter(made, job).runs.map(({prompt}) => prompt),
          ['A longer coat'],
        )
        assert.lengthOf(saidAfter(made, undefined).runs, 0)
      }).pipe(Effect.provide(layer())),
    // The whole script: it takes a second or two, more on a busy computer.
    20_000,
  )

  it.live('wait for an answer, and stop when told', () =>
    Effect.gen(function* () {
      const {output} = yield* invoke('recreate', {...given, ask: true}, web)
      assert.strictEqual((yield* until(output.thread, 'asking')).question?.stage, 'figure')
      yield* invoke('recreate.answer', {thread: output.thread}, web)
      yield* until(output.thread, 'working')
      yield* invoke('agent.stop', {thread: output.thread}, web)
      yield* until(output.thread, 'stopped')
    }).pipe(Effect.provide(layer())),
  )

  it.live('refuse a person who looks young', () =>
    Effect.gen(function* () {
      const {output} = yield* invoke('recreate', {...given, notes: 'a child'}, web)
      const {problem, study} = yield* until(output.thread, 'failed')
      assert.include(problem, 'adults only')
      assert.isFalse(study?.adult)
    }).pipe(Effect.provide(layer())),
  )
})
