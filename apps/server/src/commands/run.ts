// `run`: a script or a list of commands as one step, and what is asked for after it: renders, the check, files.
import {
  EPIC_NOTICE_SHORT,
  findCommand,
  InvalidInput,
  NAMED_VIEW_NAMES,
  NotFound,
  type CommandInputDecoded,
} from '@exhuman/contracts'
import {readFile} from 'node:fs/promises'
import {basename, extname, isAbsolute, join} from 'node:path'
import * as Effect from 'effect/Effect'
import * as Predicate from 'effect/Predicate'
import {editLine} from '../script/changes.ts'
import {runScript} from '../script/sandbox.ts'
import {atStep} from '../services/command-errors.ts'
import * as Files from '../services/Files.ts'
import type {SessionError} from '../services/LiveSession.ts'
import * as Sessions from '../services/Sessions.ts'
import type {Handled, SessionCaller, SessionHandlers} from './handler.ts'

type RunInput = CommandInputDecoded<'run'>

const DEFAULT_SIZE = 768
/** Longer lists of changes say less, not more. */
const MAX_CHANGES = 40

const sourceOf = (input: RunInput, cwd: string | undefined) => {
  if (input.script !== undefined) return Effect.succeed({source: input.script, file: undefined})
  const path = Files.absolute(input.file ?? '', cwd)
  return Effect.tryPromise({
    try: async () => ({source: await readFile(path, 'utf8'), file: path}),
    catch: () => new NotFound({resource: 'file', id: path, hint: 'Pass the path of a JavaScript file.'}),
  })
}

/** What can be known to be wrong before a session is opened or changed. */
const check = Effect.fnUntraced(function* (input: RunInput, cwd: string | undefined) {
  const given = (['file', 'script', 'commands'] as const).filter(key => input[key] !== undefined)
  if (given.length !== 1)
    return yield* new InvalidInput({
      reason: given.length ? `Pass only one of ${given.join(', ')}.` : 'There is nothing to run.',
      hint: 'Pass the path of a script (`exh run character.js`), its source as `script`, or steps as `commands`.',
    })
  const unknown = input.views?.filter(view => !NAMED_VIEW_NAMES.some(name => name === view)) ?? []
  if (unknown.length)
    return yield* new InvalidInput({
      reason: `views: unknown view ${unknown.map(view => `"${view}"`).join(', ')}.`,
      hint: `Use any of: ${NAMED_VIEW_NAMES.join(', ')}.`,
    })
  if (input.commands === undefined && !(yield* sourceOf(input, cwd)).source.trim())
    return yield* new InvalidInput({reason: 'The script is empty.', hint: 'Start with `character({...})`.'})
})

/**
 * The session a run works in. One that does not exist is opened for a script, so that a single
 * command is enough to make a character from nothing.
 */
export const sessionForRun = Effect.fn('run.session')(function* (
  name: string | undefined,
  cwd: string | undefined,
  input: RunInput,
) {
  yield* check(input, cwd)
  const sessions = yield* Sessions.Sessions
  const opens = input.commands === undefined || input.preset !== undefined
  if (!opens) return {session: yield* sessions.get(name), opened: false}
  const wanted = name ?? 'default'
  return yield* sessions.get(wanted).pipe(
    Effect.map(session => ({session, opened: false})),
    Effect.catch(error =>
      error._tag === 'SessionNotFound' && error.reason === 'notFound'
        ? Effect.map(sessions.open(wanted, {preset: input.preset}), ({session}) => ({session, opened: true}))
        : Effect.fail(error),
    ),
  )
})

const texts = (value: unknown): ReadonlyArray<string> =>
  Array.isArray(value) ? value.filter(item => typeof item === 'string') : []

/** What the commands of a script changed, noted and wrote, told in a few lines. */
const makeReport = () => {
  const changes: Array<string> = []
  const notes = new Set<string>()
  const files: Array<{path: string; bytes?: number}> = []
  /** What was put on and taken off again is not a change. */
  const tell = (line: string) => {
    const putOn = line.startsWith('outfit: - ') ? changes.lastIndexOf(line.replace('outfit: - ', 'outfit: + ')) : -1
    if (putOn < 0) changes.push(line)
    else changes.splice(putOn, 1)
  }
  return {
    changes,
    notes,
    files,
    add: (name: string, input: unknown, result: unknown) => {
      const said = Predicate.isObject(result) ? (result as Record<string, unknown>) : {}
      if (name === 'character') for (const line of texts(said.changes)) tell(line)
      else if (findCommand(name)?.readOnly === false) changes.push(editLine(name, input))
      for (const note of texts(said.notes)) notes.add(note)
      // Commands answer with the full path of a file; state.set has a path too, inside the state.
      if (typeof said.path === 'string' && isAbsolute(said.path))
        files.push({path: said.path, ...(typeof said.bytes === 'number' ? {bytes: said.bytes} : {})})
    },
  }
}

const shortened = (lines: ReadonlyArray<string>) =>
  lines.length > MAX_CHANGES ? [...lines.slice(0, MAX_CHANGES), `... and ${lines.length - MAX_CHANGES} more`] : lines

/** The outputs a run was asked for, made by the commands that always make them. */
const outputs = Effect.fnUntraced(function* (caller: SessionCaller, input: RunInput) {
  const {call, session} = caller
  const made: Record<string, unknown> = {}
  const notes: Array<string> = []
  let image: Record<string, unknown> = {}
  if (input.qa === true) {
    if (findCommand('qa') === undefined) notes.push('qa: this version has no `qa` command.')
    else made.qa = yield* call('qa', {})
  }
  if (input.views !== undefined) {
    const size = input.size ?? DEFAULT_SIZE
    const {out} = input
    const result = (yield* call('render.sheet', {
      views: input.views,
      tileHeight: size,
      tileWidth: Math.max(64, Math.round(size * 0.75)),
      ...(out === undefined ? {} : {out: extname(out) === '.png' ? out : join(out, `${session.name}.png`)}),
    })) as Record<string, unknown>
    const {path, width, height, views, imageBase64} = result
    made.sheet = {path, width, height, views}
    image = {imageBase64, notice: EPIC_NOTICE_SHORT}
  }
  const files: Array<{path: string; bytes?: number}> = []
  const write = Effect.fnUntraced(function* (command: string, options: unknown) {
    const {path, bytes} = (yield* call(command, options)) as {path: string; bytes: number}
    files.push({path, bytes})
    if (command === 'export') image.notice = EPIC_NOTICE_SHORT
  })
  if (input.save !== undefined) yield* write('session.save', {path: input.save})
  if (input.glb !== undefined) yield* write('export', {format: 'glb', out: input.glb})
  if (input.game !== undefined) yield* write('export', {format: 'game', out: input.game})
  return {made, notes, files, image}
})

const runSteps = (caller: SessionCaller, commands: NonNullable<RunInput['commands']>) =>
  Effect.forEach(commands, ({command, input}, index) =>
    caller.call(command, input).pipe(
      Effect.map(result => ({command, result})),
      Effect.mapError((error): SessionError =>
        error._tag === 'SessionStoreError' ? error : atStep(error, index + 1, command),
      ),
    ),
  )

const startOver = (caller: SessionCaller, input: RunInput): Handled =>
  input.fresh === true && caller.opened !== true
    ? caller.call('session.reset', input.preset === undefined ? {} : {preset: input.preset})
    : Effect.void

export const runHandlers: SessionHandlers = {
  run: (caller, input) =>
    Effect.gen(function* () {
      const {session, cwd, opened = false} = caller
      yield* startOver(caller, input)
      const about = {session: session.name, ...(opened ? {opened} : {})}
      if (input.commands !== undefined) {
        const results = yield* runSteps(caller, input.commands)
        const {made, notes, files, image} = yield* outputs(caller, input)
        return {
          results,
          ...(opened ? about : {}),
          ...made,
          ...(files.length ? {files} : {}),
          ...(notes.length ? {notes} : {}),
          ...image,
        }
      }
      const report = makeReport()
      const {source, file} = yield* sourceOf(input, cwd)
      const log = yield* runScript({
        source,
        file: file === undefined ? undefined : basename(file),
        args: input.args,
        call: (name, values) =>
          Effect.tap(caller.call(name, values), result => Effect.sync(() => report.add(name, values, result))),
      })
      const {made, notes, files, image} = yield* outputs(caller, input)
      const written = [...report.files, ...files]
      const said = [...report.notes, ...notes]
      return {
        ...about,
        changes: shortened(report.changes),
        ...(said.length ? {notes: said} : {}),
        ...(log.length ? {log} : {}),
        ...made,
        ...(written.length ? {files: written} : {}),
        ...image,
      }
    }),
}
