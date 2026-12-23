import {
  CommandError,
  FILE_CHUNK_BYTES,
  FILE_MIME,
  FeatureUnavailable,
  InternalError,
  NotFound,
  SessionExists,
  SessionNotFound,
  UnknownCommand,
  decodeCommandInput,
  findCommand,
  personOnlyViolation,
  runsInDaemon,
  toErrorBody,
  type AnyCommand,
  type Attachment,
  type ChangeSummary,
  type CommandInputDecoded,
  type DaemonEvent,
  type DaemonEventType,
  type DaemonStatus,
  type FilePart,
  type Frame,
  type FrameRequest,
  type InvokeRequest,
  type InvokeResult,
  type KnownCommandName,
  type Revision,
  type SessionInfo,
  type SessionState,
  type SessionStatus,
  type SetupStatus,
  type ViewportRequest,
} from '@exhuman/contracts'
import * as Clock from 'effect/Clock'
import * as Context from 'effect/Context'
import * as Duration from 'effect/Duration'
import * as Effect from 'effect/Effect'
import * as Layer from 'effect/Layer'
import * as Predicate from 'effect/Predicate'
import * as PubSub from 'effect/PubSub'
import * as Queue from 'effect/Queue'
import * as Schema from 'effect/Schema'
import * as Stream from 'effect/Stream'
import {makeAgents} from './agents'
import {
  cloneState,
  diffStates,
  handlers,
  hashState,
  initialState,
  PRESETS,
  type Ctx,
  type FakeState,
  type PresetName,
} from './document'
import {FrameRenderer} from './FrameRenderer'
import {sample} from './sample'
import {sceneFor} from './scene'
import {jsonSchema} from '@exhuman/contracts'

interface Step {
  readonly revision: number
  readonly command: string
  readonly client: string | null
  readonly input: unknown
  readonly changed: ReadonlyArray<string>
  readonly at: string
  readonly before: FakeState
  readonly after: FakeState
  readonly coalesce: string | undefined
}

interface SnapshotRecord {
  readonly name: string
  readonly revision: number
  readonly at: string
  readonly note: string | undefined
  readonly state: FakeState
}

interface SessionRecord {
  readonly name: string
  preset: PresetName
  characterName: string
  status: SessionStatus
  readonly createdAt: string
  lastUsed: string | null
  state: FakeState
  source: string | null
  savedPath: string | null
  revision: number
  undo: Array<Step>
  redo: Array<Step>
  readonly snapshots: Map<string, SnapshotRecord>
}

/** What session.save wrote to a path, so session.open can read it back. */
interface Project {
  readonly preset: PresetName
  readonly characterName: string
  readonly state: FakeState
}

interface Viewer {
  readonly session: string
  request: FrameRequest
  readonly wake: Queue.Queue<void>
}

const isCommandError = Schema.is(CommandError)
const revision = (value: number) => value as Revision

type Agents = Effect.Success<ReturnType<typeof makeAgents>>

export interface FakeOptions {
  readonly latency: Duration.Input
  /** One beat of the scripted agents. */
  readonly pace?: Duration.Input
  readonly sessions: ReadonlyArray<{
    readonly name: string
    readonly preset: PresetName
    readonly status?: SessionStatus
  }>
}

export const defaultOptions: FakeOptions = {
  latency: '30 millis',
  sessions: [
    {name: 'hero', preset: 'asian'},
    {name: 'study-b', preset: 'neutral', status: 'parked'},
  ],
}

export class FakeDaemon extends Context.Service<
  FakeDaemon,
  {
    readonly invoke: (request: InvokeRequest) => Effect.Effect<InvokeResult, CommandError>
    readonly sessionInfo: (name: string) => Effect.Effect<SessionInfo, SessionNotFound>
    readonly sessionState: (name: string) => Effect.Effect<SessionState, CommandError>
    readonly status: Effect.Effect<DaemonStatus>
    readonly setupStatus: Effect.Effect<SetupStatus>
    readonly events: (filter: {
      readonly session?: string | undefined
      readonly types?: ReadonlyArray<DaemonEventType> | undefined
    }) => Stream.Stream<DaemonEvent>
    readonly frame: (request: ViewportRequest) => Effect.Effect<Frame, CommandError>
    readonly openViewport: (request: ViewportRequest) => Stream.Stream<Frame, CommandError>
    readonly updateViewport: (request: ViewportRequest) => Effect.Effect<void, CommandError>
    readonly readFile: (path: string) => Stream.Stream<FilePart, NotFound>
    readonly agents: Agents
  }
>()('exhuman/web/fake/FakeDaemon') {}

const prunedInput = (input: unknown) => {
  const text = JSON.stringify(input ?? {})
  return text.length > 2000 ? '<large input>' : (input ?? {})
}

const runHandler = (name: string, ctx: Ctx, input: unknown): unknown => {
  const handler = handlers[name as KnownCommandName] as ((ctx: Ctx, input: unknown) => unknown) | undefined
  if (handler !== undefined) return handler(ctx, input)
  ctx.state.extra[name] = input
  return undefined
}

const make = (options: FakeOptions) =>
  Effect.gen(function* () {
    const renderer = yield* FrameRenderer
    const pubsub = yield* PubSub.unbounded<DaemonEvent>()
    const sessions = new Map<string, SessionRecord>()
    const viewers = new Map<string, Viewer>()
    const files = new Map<string, Uint8Array>()
    const projects = new Map<string, Project>()
    const startedAt = yield* Clock.currentTimeMillis
    const nowIso = Clock.currentTimeMillis.pipe(Effect.map(millis => new Date(millis).toISOString()))

    const publish = (event: DaemonEvent) => PubSub.publish(pubsub, event).pipe(Effect.asVoid)

    const createSession = (name: string, preset: PresetName, status: SessionStatus, at: string): SessionRecord => {
      const record: SessionRecord = {
        name,
        preset,
        characterName: PRESETS[preset].characterName,
        status,
        createdAt: at,
        lastUsed: status === 'ready' ? at : null,
        state: initialState(preset),
        source: null,
        savedPath: null,
        revision: 0,
        undo: [],
        redo: [],
        snapshots: new Map(),
      }
      sessions.set(name, record)
      return record
    }

    const bootAt = new Date(startedAt).toISOString()
    for (const seed of options.sessions) createSession(seed.name, seed.preset, seed.status ?? 'ready', bootAt)

    const info = (record: SessionRecord): SessionInfo => ({
      name: record.name,
      status: record.status,
      busy: false,
      preset: record.preset,
      characterName: record.characterName,
      revision: revision(record.revision),
      undo: record.undo.length,
      redo: record.redo.length,
      snapshots: [...record.snapshots.keys()],
      stateHash: hashState(record.state),
      createdAt: record.createdAt,
      lastUsed: record.lastUsed,
      source: record.source,
      savedPath: record.savedPath,
    })

    const liveSession = (name: string | undefined): Effect.Effect<SessionRecord, SessionNotFound> => {
      if (name === undefined)
        return Effect.fail(
          new SessionNotFound({
            session: null,
            reason: 'notSelected',
            hint: 'Pick a session first.',
          }),
        )
      const record = sessions.get(name)
      if (record === undefined) return Effect.fail(new SessionNotFound({session: name, reason: 'notFound'}))
      if (record.status !== 'ready') {
        return Effect.fail(
          new SessionNotFound({
            session: name,
            reason: 'notLive',
            hint: `Open it with session.open ${name}.`,
          }),
        )
      }
      return Effect.succeed(record)
    }

    const wakeViewers = (session: string) =>
      Effect.forEach(
        [...viewers.values()].filter(viewer => viewer.session === session),
        viewer => Queue.offer(viewer.wake, undefined),
        {discard: true},
      )

    const announceChange = (
      record: SessionRecord,
      command: string,
      client: string | null,
      changed: ReadonlyArray<string>,
      merged: boolean,
    ) =>
      Effect.gen(function* () {
        yield* publish({
          type: 'state.changed',
          session: record.name,
          at: yield* nowIso,
          revision: revision(record.revision),
          stateHash: hashState(record.state),
          command,
          client,
          changed,
          ...(merged ? {merged} : {}),
        })
        yield* wakeViewers(record.name)
      })

    const journal = (
      record: SessionRecord,
      command: string,
      request: InvokeRequest,
      before: FakeState,
    ): Effect.Effect<ChangeSummary> =>
      Effect.gen(function* () {
        const {changed, diff} = diffStates(before, record.state)
        if (diff.length === 0) return {changed: [], revision: revision(record.revision), diff: []}
        const client = request.client ?? null
        const last = record.undo.at(-1)
        const start =
          request.coalesce !== undefined && last?.coalesce === request.coalesce && record.redo.length === 0
            ? last?.before
            : undefined
        const merged = start !== undefined
        const across = merged ? diffStates(start, record.state).changed : changed
        record.revision += 1
        const at = yield* nowIso
        const step: Step = {
          revision: record.revision,
          command,
          client,
          input: request.input,
          changed: across,
          at,
          before: start ?? before,
          after: cloneState(record.state),
          coalesce: request.coalesce,
        }
        // A drag that ends where it started leaves no step behind.
        record.undo = [
          ...(merged ? record.undo.slice(0, -1) : record.undo),
          ...(across.length > 0 ? [step] : []),
        ].slice(-200)
        record.redo = []
        yield* announceChange(record, command, client, changed, merged)
        return {
          changed,
          revision: revision(record.revision),
          diff: diff.slice(0, 24),
          ...(merged ? {coalesced: true} : {}),
        }
      })

    const history = (record: SessionRecord, direction: 'undo' | 'redo', steps: number) =>
      Effect.gen(function* () {
        const stack = direction === 'undo' ? record.undo : record.redo
        if (stack.length === 0)
          return yield* new NotFound({
            resource: direction,
            id: record.name,
            hint: `Nothing to ${direction}.`,
          })
        const taken = stack.slice(-steps).reverse()
        const before = cloneState(record.state)
        for (const step of taken) {
          if (direction === 'undo') {
            record.undo.pop()
            record.redo.push(step)
            record.state = cloneState(step.before)
          } else {
            record.redo.pop()
            record.undo.push(step)
            record.state = cloneState(step.after)
          }
        }
        record.revision += 1
        const {changed} = diffStates(before, record.state)
        return {taken, changed}
      })

    const runPage = (record: SessionRecord, command: AnyCommand, input: unknown) =>
      Effect.try({
        try: () => runHandler(command.name, {state: record.state, session: record.name, preset: record.preset}, input),
        catch: error =>
          isCommandError(error)
            ? error
            : new InternalError({
                operation: command.name,
                cause: Predicate.isError(error) ? error.message : String(error),
              }),
      })

    const daemonStatus: Effect.Effect<DaemonStatus> = Effect.gen(function* () {
      const now = yield* Clock.currentTimeMillis
      return {
        pid: 4242,
        version: '0.1.0-fake',
        uptimeSeconds: Math.round((now - startedAt) / 1000),
        home: '~/.exhuman',
        viewers: viewers.size,
        engine: {
          url: 'fake://engine',
          gpuMode: 'metal',
          renderer: 'Synthetic frames (fake backend)',
          serverMs: 0,
          browserMs: 0,
        },
        gpu: {renderer: 'Synthetic renderer', vendor: 'exhuman fake', gpuMode: 'metal'},
        setup: {ready: true, root: '~/.exhuman/assets'},
        sessions: [...sessions.values()].map(record => ({
          name: record.name,
          status: record.status,
          revision: revision(record.revision),
        })),
        idleShutdownSeconds: 1800,
        sessionIdleSeconds: 900,
      }
    })

    const setupStatus: Effect.Effect<SetupStatus> = Effect.succeed({
      ready: true,
      root: '~/.exhuman/assets',
      groups: [
        {
          id: 'character',
          title: 'Character body and head',
          use: 'Body, face and skin',
          publisher: 'Fake publisher',
          license: 'Fake licence',
          downloadBytes: 0,
          ready: true,
          missing: 0,
        },
        {
          id: 'grooms',
          title: 'Hair and grooms',
          use: 'Hair, brows and lashes',
          publisher: 'Fake publisher',
          license: 'Fake licence',
          downloadBytes: 0,
          ready: true,
          missing: 0,
        },
      ],
      optional: [
        {
          id: 'athletic',
          title: 'Athletic body source',
          publisher: 'Fake publisher',
          license: 'Fake licence',
          installed: false,
        },
      ],
      tools: {python: null, decoder: 'builtin'},
    })

    const runDaemonCommand = (
      command: AnyCommand,
      input: unknown,
      request: InvokeRequest,
    ): Effect.Effect<
      {
        readonly output: unknown
        readonly change?: ChangeSummary
        readonly attachments?: ReadonlyArray<Attachment>
      },
      CommandError
    > =>
      Effect.gen(function* () {
        const at = yield* nowIso
        if (command.group === 'agent')
          return {output: yield* agents.run(command.name, input, request.session ?? 'default')}
        switch (command.name) {
          case 'session.open': {
            const open = input as CommandInputDecoded<'session.open'>
            const name = open.name ?? request.session ?? 'default'
            const existing = sessions.get(name)
            const starts = open.preset !== undefined || open.path !== undefined
            if (existing !== undefined && starts && !open.replace) {
              return yield* new SessionExists({
                session: name,
                live: existing.status === 'ready',
                hint: `Resume it with session.open ${name}, or pass --replace true to start over.`,
              })
            }
            if (existing?.status === 'ready' && !open.replace)
              return {output: {...info(existing), recovered: false, openMs: 0}}
            const project = open.path === undefined ? undefined : projects.get(open.path)
            if (open.path !== undefined && project === undefined) {
              return yield* new NotFound({
                resource: 'projectFile',
                id: open.path,
                hint: 'The fake backend opens only projects that this page saved.',
              })
            }
            const recovered = existing !== undefined && !open.replace
            const record = recovered
              ? existing
              : createSession(name, project?.preset ?? open.preset ?? 'asian', 'ready', at)
            if (project !== undefined && open.path !== undefined) {
              record.characterName = project.characterName
              record.state = cloneState(project.state)
              record.source = open.path
            }
            record.status = 'ready'
            record.lastUsed = at
            yield* publish({
              type: 'session.opened',
              session: name,
              at,
              revision: revision(record.revision),
              preset: record.preset,
              recovered,
            })
            return {output: {...info(record), recovered, openMs: 412}}
          }
          case 'session.list':
            return {output: {sessions: [...sessions.values()].map(info)}}
          case 'session.close': {
            const close = input as CommandInputDecoded<'session.close'>
            const name = close.name ?? request.session
            const record = name === undefined ? undefined : sessions.get(name)
            if (record === undefined || name === undefined) {
              return yield* new SessionNotFound({
                session: name ?? null,
                reason: name === undefined ? 'notSelected' : 'notFound',
              })
            }
            record.status = 'parked'
            if (close.forget) sessions.delete(name)
            yield* publish({
              type: 'session.closed',
              session: name,
              at,
              revision: revision(record.revision),
            })
            return {output: {closed: true, forgotten: close.forget}}
          }
          case 'daemon.status':
            return {output: yield* daemonStatus}
          case 'daemon.stop':
            return yield* new FeatureUnavailable({
              feature: 'daemon.stop',
              reason: 'The fake backend lives in this page and cannot stop.',
            })
        }
        const record = yield* liveSession(request.session)
        record.lastUsed = at
        switch (command.name) {
          case 'session.info':
            return {
              output: {...info(record), engine: {gpuMode: 'metal', url: 'fake://engine'}},
            }
          case 'session.reset': {
            const reset = input as CommandInputDecoded<'session.reset'>
            const before = cloneState(record.state)
            record.state = initialState(reset.preset ?? record.preset)
            return {
              output: {preset: reset.preset ?? record.preset},
              change: yield* journal(record, command.name, request, before),
            }
          }
          case 'session.save': {
            const save = input as CommandInputDecoded<'session.save'>
            const bytes = new TextEncoder().encode(JSON.stringify(record.state))
            const replaced = files.has(save.path)
            files.set(save.path, bytes)
            projects.set(save.path, {
              preset: record.preset,
              characterName: record.characterName,
              state: cloneState(record.state),
            })
            record.savedPath = save.path
            return {
              output: {path: save.path, bytes: bytes.length, stateHash: hashState(record.state), replaced},
            }
          }
          case 'undo':
          case 'redo': {
            const steps = (input as CommandInputDecoded<'undo'>).steps
            const {taken, changed} = yield* history(record, command.name, steps)
            yield* announceChange(record, command.name, request.client ?? null, changed, false)
            const moved = taken.map(step => ({
              revision: revision(step.revision),
              command: step.command,
            }))
            const base = {
              revision: revision(record.revision),
              stateHash: hashState(record.state),
            }
            return {
              output: command.name === 'undo' ? {...base, undone: moved} : {...base, redone: moved},
              change: {changed, revision: revision(record.revision), diff: []},
            }
          }
          case 'history': {
            const limit = (input as CommandInputDecoded<'history'>).limit
            const row = (step: Step) => ({
              revision: revision(step.revision),
              command: step.command,
              client: step.client,
              input: step.input ?? {},
              changed: step.changed.slice(0, 12),
              at: step.at,
            })
            return {
              output: {
                revision: revision(record.revision),
                undo: record.undo.slice(-limit).reverse().map(row),
                redo: record.redo.slice(-limit).reverse().map(row),
              },
            }
          }
          case 'snapshot.create': {
            const create = input as CommandInputDecoded<'snapshot.create'>
            record.snapshots.set(create.name, {
              name: create.name,
              revision: record.revision,
              at,
              note: create.note,
              state: cloneState(record.state),
            })
            yield* publish({
              type: 'snapshot.created',
              session: record.name,
              at,
              revision: revision(record.revision),
              name: create.name,
            })
            return {
              output: {
                name: create.name,
                revision: revision(record.revision),
                stateHash: hashState(record.state),
              },
            }
          }
          case 'snapshot.list':
            return {
              output: {
                snapshots: [...record.snapshots.values()].map(snapshot => ({
                  name: snapshot.name,
                  revision: revision(snapshot.revision),
                  stateHash: hashState(snapshot.state),
                  at: snapshot.at,
                  ...(snapshot.note !== undefined ? {note: snapshot.note} : {}),
                })),
              },
            }
          case 'snapshot.restore':
          case 'snapshot.delete':
          case 'snapshot.diff': {
            const name = (input as CommandInputDecoded<'snapshot.restore'>).name
            const snapshot = record.snapshots.get(name)
            if (snapshot === undefined) {
              return yield* new NotFound({
                resource: 'snapshot',
                id: name,
                hint: 'See snapshot.list for the names.',
              })
            }
            if (command.name === 'snapshot.delete') {
              record.snapshots.delete(name)
              yield* publish({
                type: 'snapshot.deleted',
                session: record.name,
                at,
                revision: revision(record.revision),
                name,
              })
              return {output: {deleted: true}}
            }
            if (command.name === 'snapshot.diff') {
              const {diff} = diffStates(snapshot.state, record.state)
              const limit = (input as CommandInputDecoded<'snapshot.diff'>).limit
              return {output: {equal: diff.length === 0, diff: diff.slice(0, limit)}}
            }
            const before = cloneState(record.state)
            record.state = cloneState(snapshot.state)
            const change = yield* journal(record, command.name, request, before)
            yield* publish({
              type: 'snapshot.restored',
              session: record.name,
              at,
              revision: revision(record.revision),
              name,
            })
            return {output: {name, stateHash: hashState(record.state), exact: true}, change}
          }
          case 'run': {
            const batch = input as CommandInputDecoded<'run'>
            if (batch.commands === undefined)
              return yield* new FeatureUnavailable({feature: 'A script in run', reason: 'This is not the real daemon.'})
            const before = cloneState(record.state)
            const results: Array<{command: string; result: unknown}> = []
            for (const step of batch.commands) {
              const inner = findCommand(step.command)
              if (inner === undefined) {
                record.state = before
                return yield* new UnknownCommand({command: step.command, kind: 'command'})
              }
              if (!inner.batchable || inner.runsIn !== 'page') {
                record.state = before
                return yield* new FeatureUnavailable({
                  feature: `${step.command} in run`,
                  reason: 'Only editing commands can run in a batch.',
                })
              }
              const decoded = yield* decodeCommandInput(inner, step.input).pipe(
                Effect.tapError(() => Effect.sync(() => (record.state = before))),
              )
              const result = yield* runPage(record, inner, decoded).pipe(
                Effect.tapError(() => Effect.sync(() => (record.state = before))),
              )
              results.push({command: step.command, result: result ?? {}})
            }
            return {
              output: {results},
              change: yield* journal(record, command.name, request, before),
            }
          }
        }
        const before = cloneState(record.state)
        const output = yield* runPage(record, command, input)
        const attachments: Array<Attachment> = []
        if (command.name === 'render' && request.includeImage === true) {
          const render = input as CommandInputDecoded<'render'>
          const scene = sceneFor(record.state, {...render, format: 'png', quality: 1}, record.revision)
          attachments.push({kind: 'image', image: yield* renderer.render(scene)})
        }
        if (
          command.name === 'export' &&
          Predicate.isObject(output) &&
          'path' in output &&
          Predicate.isString(output.path)
        ) {
          files.set(
            output.path,
            new TextEncoder().encode(`exhuman fake export\nsession: ${record.name}\nrevision: ${record.revision}\n`),
          )
        }
        // Of the page commands, only animation.play and animation.stop change the view alone.
        if (!command.readOnly && !command.journaled) {
          const {playback} = record.state
          yield* publish({
            type: 'playback.changed',
            session: record.name,
            at,
            revision: revision(record.revision),
            clip: playback === null ? null : {id: playback.clip, time: playback.time, playing: playback.playing},
          })
          yield* wakeViewers(record.name)
        }
        return {
          output: output ?? sample(jsonSchema(command.output)),
          ...(command.journaled ? {change: yield* journal(record, command.name, request, before)} : {}),
          attachments,
        }
      })

    const invoke = (request: InvokeRequest): Effect.Effect<InvokeResult, CommandError> =>
      Effect.gen(function* () {
        const started = yield* Clock.currentTimeMillis
        const command = findCommand(request.command)
        const finish = (
          outcome:
            | {
                readonly ok: true
                readonly change?: ChangeSummary | undefined
                readonly path?: string | undefined
              }
            | {readonly ok: false; readonly error: CommandError},
        ) =>
          Effect.gen(function* () {
            const ended = yield* Clock.currentTimeMillis
            yield* publish({
              type: 'command',
              session: command?.scope === 'session' ? (request.session ?? null) : null,
              at: new Date(ended).toISOString(),
              command: request.command,
              ...(request.client !== undefined ? {client: request.client} : {}),
              readOnly: command?.readOnly ?? true,
              ms: ended - started,
              input: prunedInput(request.input),
              ...(request.coalesce !== undefined ? {coalesce: request.coalesce} : {}),
              ok: outcome.ok,
              ...(outcome.ok
                ? outcome.change !== undefined && outcome.change.changed.length > 0
                  ? {
                      changed: outcome.change.changed,
                      revision: outcome.change.revision,
                      diff: outcome.change.diff.slice(0, 8),
                    }
                  : {}
                : {error: toErrorBody(outcome.error)}),
              ...(outcome.ok && outcome.path !== undefined ? {path: outcome.path} : {}),
            })
            return ended - started
          })
        const run = Effect.gen(function* () {
          if (command === undefined) return yield* new UnknownCommand({command: request.command, kind: 'command'})
          if (!runsInDaemon(command)) {
            return yield* new FeatureUnavailable({
              feature: command.name,
              reason: 'This command runs only in the CLI.',
              hint: `Run \`exh ${command.name}\` in a terminal.`,
            })
          }
          const violation = personOnlyViolation(command, request.input)
          if (violation !== undefined) return yield* violation
          const input = yield* decodeCommandInput(command, request.input)
          yield* Effect.sleep(command.runsIn === 'page' ? options.latency : 0)
          const result = yield* runDaemonCommand(command, input, request)
          const output = yield* Schema.encodeUnknownEffect(command.output)(result.output).pipe(
            Effect.mapError(error => new InternalError({operation: `${command.name} output`, cause: error.message})),
          )
          return {...result, output}
        })
        const result = yield* run.pipe(Effect.tapError(error => finish({ok: false, error})))
        const path =
          Predicate.isObject(result.output) && 'path' in result.output && Predicate.isString(result.output.path)
            ? result.output.path
            : undefined
        const ms = yield* finish({ok: true, change: result.change, path})
        return {
          output: result.output,
          attachments: result.attachments ?? [],
          ms,
          ...(result.change !== undefined ? {change: result.change} : {}),
        }
      })

    const renderFrame = (session: string, request: FrameRequest) =>
      Effect.gen(function* () {
        const record = yield* liveSession(session)
        const started = yield* Clock.currentTimeMillis
        const scene = sceneFor(record.state, request, record.revision)
        const image = yield* renderer.render(scene)
        const ended = yield* Clock.currentTimeMillis
        return {
          image,
          camera: scene.camera,
          revision: revision(record.revision),
          stateHash: hashState(record.state),
          renderMs: ended - started,
        } satisfies Frame
      })

    const agents: Agents = yield* makeAgents({
      invoke,
      publish,
      files,
      scope: yield* Effect.scope,
      pace: options.pace ?? '700 millis',
      render: (session, view) =>
        Effect.flatMap(liveSession(session), record =>
          renderer.render(
            sceneFor(record.state, {view, width: 600, height: 800, format: 'png', quality: 1}, record.revision),
          ),
        ),
    })

    const viewerKey = (request: ViewportRequest) => `${request.session}\u0000${request.viewer}`

    const openViewport = (request: ViewportRequest): Stream.Stream<Frame, CommandError> =>
      Stream.unwrap(
        Effect.gen(function* () {
          yield* liveSession(request.session)
          const key = viewerKey(request)
          const wake = yield* Queue.sliding<void>(1)
          viewers.set(key, {session: request.session, request: request.request, wake})
          yield* Queue.offer(wake, undefined)
          return Stream.fromQueue(wake).pipe(
            Stream.mapEffect(() => {
              const viewer = viewers.get(key)
              return viewer === undefined ? Effect.never : renderFrame(viewer.session, viewer.request)
            }),
            Stream.ensuring(Effect.sync(() => viewers.delete(key))),
          )
        }),
      )

    const updateViewport = (request: ViewportRequest) =>
      Effect.gen(function* () {
        yield* liveSession(request.session)
        const viewer = viewers.get(viewerKey(request))
        if (viewer === undefined) return
        viewer.request = request.request
        yield* Queue.offer(viewer.wake, undefined)
      })

    const readFile = (path: string): Stream.Stream<FilePart, NotFound> => {
      const bytes = files.get(path)
      if (bytes === undefined) return Stream.fail(new NotFound({resource: 'file', id: path}))
      const name = path.split('/').at(-1) ?? 'download'
      const extension = name.includes('.') ? `.${name.split('.').at(-1)}` : ''
      const mimeType = (FILE_MIME as Record<string, string>)[extension] ?? 'application/octet-stream'
      const chunks: Array<FilePart> = [{type: 'header', name, mimeType, size: bytes.length}]
      for (let offset = 0; offset < bytes.length; offset += FILE_CHUNK_BYTES) {
        chunks.push({
          type: 'chunk',
          offset,
          bytes: bytes.slice(offset, offset + FILE_CHUNK_BYTES),
        })
      }
      return Stream.fromIterable(chunks)
    }

    return FakeDaemon.of({
      invoke,
      sessionInfo: name => {
        const record = sessions.get(name)
        return record === undefined
          ? Effect.fail(new SessionNotFound({session: name, reason: 'notFound'}))
          : Effect.succeed(info(record))
      },
      sessionState: name =>
        liveSession(name).pipe(
          Effect.map(record => ({
            state: record.state,
            revision: revision(record.revision),
            stateHash: hashState(record.state),
          })),
        ),
      status: daemonStatus,
      setupStatus,
      events: filter =>
        Stream.concat(
          Stream.fromEffect(
            nowIso.pipe(
              Effect.map((at): DaemonEvent => ({
                type: 'hello',
                session: filter.session ?? null,
                at,
              })),
            ),
          ),
          Stream.fromPubSub(pubsub).pipe(
            Stream.filter(
              event =>
                (filter.types === undefined || filter.types.includes(event.type)) &&
                (filter.session === undefined || !('session' in event) || event.session === filter.session),
            ),
          ),
        ),
      frame: request => renderFrame(request.session, request.request),
      openViewport,
      updateViewport,
      readFile,
      agents,
    })
  })

export const layer = (options: FakeOptions = defaultOptions) => Layer.effect(FakeDaemon, make(options))
