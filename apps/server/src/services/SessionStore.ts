// Sessions on disk: $EXH_HOME/sessions/<name>/session.json with the states it refers to in objects/.
// See parked-journal.ts for the format.
import {lstat, mkdir, readdir, readFile, rename, rm, writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import {InvalidInput, SESSION_NAME_PATTERN} from '@exhuman/contracts'
import * as Context from 'effect/Context'
import * as Effect from 'effect/Effect'
import * as Layer from 'effect/Layer'
import * as Schema from 'effect/Schema'
import * as Semaphore from 'effect/Semaphore'
import {Journal, type State} from '../journal.ts'
import {decodeJournal, encodeJournal, objectName, parseIndex, type ParkedIndex} from '../parked-journal.ts'
import {paths} from '../paths.ts'
import * as DaemonLog from './DaemonLog.ts'

export interface SessionMeta {
  name: string
  preset: string
  createdAt: string
  source?: string | undefined
  savedPath?: string | undefined
}

export interface SavedSession {
  readonly meta: SessionMeta
  readonly state: State | null
  readonly journal: Journal
}

/** What a list of sessions shows of one that is only on disk. */
export interface ParkedSummary {
  readonly preset: string
  readonly characterName: string | null
  readonly revision: number
  readonly undo: number
  readonly redo: number
  readonly snapshots: ReadonlyArray<string>
  readonly createdAt: string
  readonly source: string | null
  readonly savedPath: string | null
}

export class SessionStoreError extends Schema.TaggedError<SessionStoreError>()('SessionStoreError', {
  session: Schema.String,
  operation: Schema.Literals(['load', 'save', 'forget']),
  cause: Schema.Defect(),
}) {
  override get message() {
    return `Cannot ${this.operation} session "${this.session}".`
  }
}

export interface SaveRequest extends SavedSession {
  /** Digests of states already written, so an unchanged one is not serialized again. */
  readonly objectIds: WeakMap<object, string>
  /** Asked again when the disk is free: a session closed by then must not come back. */
  readonly isOpen: () => boolean
}

export class SessionStore extends Context.Service<
  SessionStore,
  {
    readonly save: (request: SaveRequest) => Effect.Effect<void, SessionStoreError | InvalidInput>
    /** `objectIds` is filled with the digests of the states read. */
    readonly load: (
      name: string,
      objectIds?: WeakMap<object, string>,
    ) => Effect.Effect<SavedSession | null, SessionStoreError | InvalidInput>
    /** Reads only the index. */
    readonly summary: (name: string) => Effect.Effect<ParkedSummary | null, SessionStoreError | InvalidInput>
    readonly names: Effect.Effect<ReadonlyArray<string>>
    readonly forget: (name: string) => Effect.Effect<void, SessionStoreError | InvalidInput>
  }
>()('exh/SessionStore') {}

export const validSessionName = (name: string) => SESSION_NAME_PATTERN.test(name)

export const sessionDir = (name: string) => join(paths().sessions, name)

async function readIndex(dir: string): Promise<ParkedIndex | SavedSession | null> {
  const bytes = await readFile(join(dir, 'session.json'), 'utf8').catch((error: NodeJS.ErrnoException) => {
    if (error.code === 'ENOENT') return null
    throw error
  })
  if (bytes === null) return null
  const data = JSON.parse(bytes)
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('Invalid parked session.')
  if (data.version !== undefined) return parseIndex(data)
  // Before version 2 the whole journal was inline.
  if (
    !data.meta ||
    typeof data.meta !== 'object' ||
    Array.isArray(data.meta) ||
    typeof data.meta.name !== 'string' ||
    typeof data.meta.preset !== 'string' ||
    typeof data.meta.createdAt !== 'string'
  ) {
    throw new Error('Invalid parked session.')
  }
  return {meta: data.meta, state: data.state ?? null, journal: Journal.fromJSON(data.journal)}
}

async function readSaved(dir: string, ids?: WeakMap<object, string>): Promise<SavedSession | null> {
  const data = await readIndex(dir)
  if (!data || !('version' in data)) return data
  return decodeJournal(data, id => readFile(join(dir, 'objects', id), 'utf8'), ids)
}

async function readSummary(dir: string): Promise<ParkedSummary | null> {
  const data = await readIndex(dir)
  if (!data) return null
  const {meta, journal} = data
  return {
    preset: meta.preset,
    characterName:
      'version' in data ? data.characterName : typeof data.state?.name === 'string' ? data.state.name : null,
    revision: journal.revision,
    undo: journal.undo.length,
    redo: journal.redo.length,
    snapshots: journal.snapshots instanceof Map ? [...journal.snapshots.keys()] : journal.snapshots.map(s => s.name),
    createdAt: meta.createdAt,
    source: meta.source ?? null,
    savedPath: meta.savedPath ?? null,
  }
}

async function write(
  dir: string,
  {meta, state, journal, objectIds}: SaveRequest,
  log: (line: string) => void,
): Promise<void> {
  const objects = join(dir, 'objects')
  for (const folder of [dir, objects]) {
    await mkdir(folder, {recursive: true, mode: 0o700})
    if (!(await lstat(folder)).isDirectory()) throw new Error('Invalid parked session directory.')
  }
  const names = new Set(
    (await readdir(objects, {withFileTypes: true})).filter(e => e.isFile() && objectName.test(e.name)).map(e => e.name),
  )
  const {index, pending, reachable} = encodeJournal(meta, state, journal, names, objectIds)
  // One private staging file per session, reused after a daemon crash. Publish the index
  // last so the previous index (including an inline legacy journal) always remains readable.
  const temp = join(dir, '.journal-pending')
  await rm(temp, {force: true})
  const publish = async (path: string, bytes: string) => {
    try {
      await writeFile(temp, bytes, {mode: 0o600, flag: 'wx'})
      await rename(temp, path)
    } catch (error) {
      if ((error as NodeJS.ErrnoException)?.code !== 'EEXIST') await rm(temp, {force: true}).catch(() => {})
      throw error
    }
  }
  for (const [id, bytes] of pending) await publish(join(objects, id), bytes)
  await publish(join(dir, 'session.json'), JSON.stringify(index))

  // A clear or interrupted migration can leave many orphans. Retire at most 16 on
  // each successful commit, and retry failures later without failing a published edit.
  let budget = 16
  for (const id of names) {
    if (reachable.has(id)) continue
    await rm(join(objects, id)).catch((error: unknown) => log(`[${meta.name}] journal cleanup: ${String(error)}`))
    if (--budget === 0) break
  }
}

const make = Effect.gen(function* () {
  const log = yield* DaemonLog.DaemonLog

  // A read must finish with the same generation it opened, and an edit, an idle park and a forget
  // can overlap outside a session's own queue. Folders whose names differ only by case can be one.
  const locks = new Map<string, {readonly semaphore: Semaphore.Semaphore; users: number}>()
  const onDisk = <A>(session: string, operation: SessionStoreError['operation'], run: (dir: string) => Promise<A>) =>
    Effect.suspend((): Effect.Effect<A, SessionStoreError | InvalidInput> => {
      if (!validSessionName(session)) return Effect.fail(new InvalidInput({reason: 'Invalid session name.'}))
      const key = session.toLowerCase()
      const lock = locks.get(key) ?? {semaphore: Semaphore.makeUnsafe(1), users: 0}
      locks.set(key, lock)
      lock.users += 1
      // Not interruptible: a reader that gives up must not let the next one in while its files are open.
      return lock.semaphore
        .withPermit(
          Effect.tryPromise({
            try: () => run(sessionDir(session)),
            catch: cause => new SessionStoreError({session, operation, cause}),
          }),
        )
        .pipe(
          Effect.uninterruptible,
          Effect.ensuring(
            Effect.sync(() => {
              if (--lock.users === 0) locks.delete(key)
            }),
          ),
        )
    })

  const save = Effect.fn('SessionStore.save')((request: SaveRequest) =>
    onDisk(request.meta.name, 'save', async dir => {
      if (!request.isOpen()) throw new Error('Cannot persist a closed session.')
      await write(dir, request, log.line)
    }),
  )
  const load = Effect.fn('SessionStore.load')((name: string, objectIds?: WeakMap<object, string>) =>
    onDisk(name, 'load', dir => readSaved(dir, objectIds)),
  )
  const summary = Effect.fn('SessionStore.summary')((name: string) => onDisk(name, 'load', readSummary))
  const forget = Effect.fn('SessionStore.forget')((name: string) =>
    onDisk(name, 'forget', dir => rm(dir, {recursive: true, force: true})),
  )
  const names = Effect.promise(() => readdir(paths().sessions).catch(() => [])).pipe(
    Effect.map(found => found.filter(validSessionName)),
  )

  return SessionStore.of({save, load, summary, forget, names})
})

export const layer = Layer.effect(SessionStore, make)
