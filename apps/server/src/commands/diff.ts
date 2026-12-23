// `render.diff`: two states of the character through one camera, and the session as it was afterwards.
import {EPIC_NOTICE_SHORT, InvalidInput, NotFound, type CommandOutput} from '@exhuman/contracts'
import * as Effect from 'effect/Effect'
import {diffValues, sameState, type State} from '../journal.ts'
import * as Files from '../services/Files.ts'
import type {LiveSession} from '../services/LiveSession.ts'
import type {SessionCaller, SessionHandlers} from './handler.ts'
import {renderOne, stamp} from './output.ts'

const wanted = (session: LiveSession, id: string, now: State) => {
  const snapshot = session.journal.snapshots.get(id)
  if (snapshot) return Effect.succeed({label: id, state: snapshot.state})
  if (!/^\d+$/.test(id))
    return Effect.fail(new NotFound({resource: 'snapshot', id, hint: 'List them with `exh snapshot.list`.'}))
  const state = session.journal.stateAt(Number(id), now)
  return state
    ? Effect.succeed({label: `revision ${id}`, state})
    : Effect.fail(
        new InvalidInput({
          reason: `Revision ${id} is not in the history any more.`,
          hint: 'List the revisions with `exh history`, or keep a state with `exh snapshot.create <name>`.',
        }),
      )
}

const CHANGES = 20

/** The values that differ, with body targets under the name that `body.set` takes instead of their number. */
const readable = Effect.fnUntraced(function* (before: State, after: State, call: SessionCaller['call']) {
  // `solved` caches what follows from the targets.
  const list = diffValues({...before, solved: null}, {...after, solved: null}, 6, '', CHANGES)
  if (!list.some(({path}) => path.startsWith('targets.'))) return list
  const {controls} = (yield* call('body.params', {})) as CommandOutput<'body.params'>
  const names = new Map(controls.map(({id, key}) => [`targets.${id}`, `body.${key}`]))
  return list.map(change => ({...change, path: names.get(change.path) ?? change.path}))
})

export const diffHandlers: SessionHandlers = {
  'render.diff': ({session, cwd, call}, {a, b, out, ...view}) =>
    Effect.gen(function* () {
      const files = yield* Files.Files
      const now = yield* session.readState
      const before = yield* wanted(session, a, now)
      const after = b === undefined ? {label: 'now', state: now} : yield* wanted(session, b, now)
      const draw = Effect.fnUntraced(function* (state: State, camera = view.camera) {
        const shown = yield* session.readState
        if (!sameState(shown, state)) yield* session.restoreState(state)
        return yield* renderOne(session, {...view, transparent: false, ...(camera && {camera})}, {areas: true})
      })
      const [first, second] = yield* Effect.gen(function* () {
        const late = yield* draw(after.state)
        const {position, target, up} = late.camera
        // The first picture sets the camera for both: the framing of a named view follows the body.
        const early = yield* draw(before.state, {position, target, ...(up && {up})})
        return [early, late] as const
      }).pipe(
        // Not a step of the history, so it has to end where it began, also when a render fails.
        Effect.onExit(() =>
          Effect.gen(function* () {
            if (!sameState(yield* session.readState, now)) yield* session.restoreState(now)
          }),
        ),
      )
      const {image, changedPercent, areas} = yield* session.renderDiff({
        before: first.image,
        after: second.image,
        maps: [second.areas, first.areas].flatMap(map => (map ? [map] : [])),
        labels: [before.label, after.label],
      })
      const path = files.targetPath({
        kind: 'renders',
        session: session.name,
        out,
        cwd,
        fallback: `${stamp()}-diff-${view.view.replace(/[^\w-]+/g, '_')}.png`,
      })
      yield* files.write(path, image.bytes)
      session.emit('render', {path, view: 'diff'})
      return {
        path,
        width: image.width,
        height: image.height,
        view: view.view,
        changedPercent,
        areas,
        diff: yield* readable(before.state, after.state, call),
        bytes: image.bytes.length,
        notice: EPIC_NOTICE_SHORT,
        imageBase64: Buffer.from(image.bytes).toString('base64'),
      }
    }),
}
