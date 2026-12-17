// Owns the engine host and all sessions, and executes commands from the spec.
import {EventEmitter} from 'node:events'
import {mkdir} from 'node:fs/promises'
import {dirname, isAbsolute, join, resolve} from 'node:path'
import {ExhError, toErrorBody} from '../errors.ts'
import {diffValues, prune} from '../journal.ts'
import {paths} from '../paths.ts'
import {commandMap} from '../registry.ts'
import type {AnyCommand, RunEnv} from '../spec.ts'
import {EngineHost} from './engine.ts'
import {Session, validSessionName} from './session.ts'

export interface RunRequest {
  command: string
  input?: unknown
  session?: string
  cwd?: string
  /** Who is calling: cli, mcp, web, or anything else (default "api"). Shown in history and events. */
  client?: string
  /** Merge consecutive journal steps with the same key into one undo step (see Journal.record). */
  coalesce?: string | undefined
}

/** A short, safe label for the calling client. */
export function clientLabel(value: unknown): string {
  return typeof value === 'string' && /^[\w.-]{1,32}$/.test(value) ? value : 'api'
}

export class Manager {
  engine: EngineHost
  sessions = new Map<string, Session>()
  events = new EventEmitter()
  files = new Set<string>()
  log: (line: string) => void
  startedAt = Date.now()
  lastActivity = Date.now()
  /** Open event streams (web UIs). The daemon does not idle out while one is connected. */
  viewers = 0
  sessionIdleSeconds = 1800
  idleShutdownSeconds = 1200
  shutdown: (reason: string) => Promise<void> = async () => {}
  private opening = new Map<string, Promise<Session>>()

  constructor(log: (line: string) => void) {
    this.log = log
    this.engine = new EngineHost(log)
    this.events.setMaxListeners(100)
  }

  // --- sessions -------------------------------------------------------------------

  async open(
    name: string,
    {preset = 'asian', replace = false, resume = true}: {preset?: string; replace?: boolean; resume?: boolean} = {},
  ) {
    if (!validSessionName(name))
      throw new ExhError(
        'invalid_input',
        `Invalid session name "${name}".`,
        'Use letters, digits, ".", "_" or "-" (max 64).',
      )
    const live = this.sessions.get(name)
    if (live && (live.status === 'ready' || live.status === 'starting')) {
      if (!replace)
        throw new ExhError(
          'session_exists',
          `Session "${name}" is already open.`,
          'Use it directly, close it, or pass --replace true.',
        )
    }
    if (live) await this.close(name)
    if (replace) await Session.forget(name)
    // Recovery source: the crashed page's last journaled state, else the parked copy on disk.
    let meta = {name, preset, createdAt: new Date().toISOString()} as Session['meta']
    let journal: Session['journal'] | undefined
    let state = null as Session['state']
    if (live?.status === 'crashed') {
      ;({meta, journal} = live)
      state = live.state
    } else if (resume && !replace) {
      const stored = await Session.load(name)
      if (stored) ({meta, journal, state} = stored)
    }
    const session = new Session(name, meta, this.engine, this.events, this.log, journal)
    this.sessions.set(name, session)
    try {
      await session.openPage(meta.preset || preset)
      if (state) {
        await session.restoreState(state)
        session.emit('session.recovered', {revision: session.journal.revision})
      }
      await session.persist()
      session.emit('session.opened', {preset: meta.preset, recovered: !!state})
      return {session, recovered: !!state}
    } catch (error) {
      await session.closePage()
      this.sessions.delete(name)
      throw error
    }
  }

  async close(name: string, {forget = false} = {}) {
    const session = this.sessions.get(name)
    if (session) {
      await session.close()
      this.sessions.delete(name)
    }
    if (forget) await Session.forget(name)
    return !!session
  }

  /** The live session, transparently reopening a parked or crashed one from disk. */
  async session(name: string | undefined): Promise<Session> {
    if (!name)
      throw new ExhError(
        'no_session',
        'No session selected.',
        'Pass --session <name> (or set EXH_SESSION), after `exh session.open --name <name>`.',
      )
    const live = this.sessions.get(name)
    if (live && live.status === 'ready') return live
    // Concurrent first requests (a web UI fires several at once) share one
    // reopen. Register it before any await, or each caller would open a page.
    const pending = this.opening.get(name)
    if (pending) return pending
    if (live?.status === 'crashed') return live // commands report page_crashed with a hint
    if (live?.status === 'starting') {
      // Opened by session.open right now: wait for it rather than opening twice.
      while (live.status === 'starting') await new Promise(resolve => setTimeout(resolve, 50))
      if (live.status === 'ready' || live.status === 'crashed') return live
    }
    const opening = (async () => {
      const stored = await Session.load(name)
      if (!stored)
        throw new ExhError(
          'no_session',
          `No session named "${name}".`,
          `Open one with \`exh session.open --name ${name}\`.`,
        )
      return (await this.open(name, {resume: true})).session
    })().finally(() => this.opening.delete(name))
    this.opening.set(name, opening)
    return opening
  }

  async list() {
    // Read the parked copies first: a session can go live while we await the
    // disk, and the live list taken afterwards must win (it used to be taken
    // first, so a session opening mid-list vanished from both halves).
    const parked = []
    for (const name of await Session.stored()) {
      if (this.sessions.has(name)) continue
      const data = await Session.load(name)
      if (!data) continue
      parked.push({
        name,
        status: 'parked',
        busy: false,
        queued: 0,
        preset: data.meta.preset,
        characterName: (data.state as any)?.name ?? null,
        revision: data.journal.revision,
        undo: data.journal.undo.length,
        redo: data.journal.redo.length,
        snapshots: [...data.journal.snapshots.keys()],
        stateHash: null,
        createdAt: data.meta.createdAt,
        lastUsed: null as any,
        openMs: 0,
        source: data.meta.source ?? null,
        savedPath: data.meta.savedPath ?? null,
        crashReason: undefined,
      })
    }
    const live = [...this.sessions.values()].map(s => s.info())
    return [...live, ...parked.filter(row => !this.sessions.has(row.name))]
  }

  // --- files ------------------------------------------------------------------------

  async outputPath(
    kind: 'renders' | 'exports',
    session: string,
    out: string | undefined,
    cwd: string | undefined,
    fallback: string,
  ) {
    let path: string
    if (out) path = isAbsolute(out) ? out : resolve(cwd || process.cwd(), out)
    else path = join(paths()[kind], session, fallback)
    await mkdir(dirname(path), {recursive: true})
    this.files.add(path)
    return path
  }

  // --- command execution ----------------------------------------------------------

  async run(request: RunRequest): Promise<unknown> {
    this.lastActivity = Date.now()
    request = {
      ...request,
      client: clientLabel(request.client),
      coalesce: typeof request.coalesce === 'string' ? request.coalesce.slice(0, 128) : undefined,
    }
    const t0 = Date.now()
    const def = commandMap.get(request.command)
    try {
      if (!def)
        throw new ExhError(
          'unknown_command',
          `Unknown command "${request.command}".`,
          'List commands with `exh describe`.',
        )
      const input = parseInput(def, request.input)
      if (def.scope === 'local') throw new ExhError('invalid_input', `${def.name} runs in the CLI, not the daemon.`)
      let result: unknown
      if (def.scope === 'daemon') result = await def.run!(this.env(undefined, request), input)
      else {
        const session = await this.session(request.session)
        result = await session.enqueue(() => this.runInSession(def, input, session, request, false))
      }
      this.announce(request, def.readOnly, Date.now() - t0, result)
      return result
    } catch (error) {
      this.announce(request, def?.readOnly ?? true, Date.now() - t0, undefined, error)
      throw error
    }
  }

  /** The activity feed: one `command` event per request, from any client. */
  private announce(request: RunRequest, readOnly: boolean, ms: number, result: unknown, error?: unknown) {
    const session =
      request.command === 'session.open' || request.command === 'session.close'
        ? ((request.input as any)?.name ?? request.session ?? 'default')
        : (request.session ?? null)
    const r = result && typeof result === 'object' ? (result as Record<string, unknown>) : {}
    let input = prune(request.input ?? {}, 3, 12)
    if (JSON.stringify(input).length > 2000) input = '<large input>'
    this.events.emit('event', {
      type: 'command',
      session,
      command: request.command,
      client: request.client,
      readOnly,
      ms,
      at: new Date().toISOString(),
      input,
      ...(request.coalesce ? {coalesce: request.coalesce} : {}),
      ok: !error,
      ...(error ? {error: toErrorBody(error)} : {}),
      ...(Array.isArray(r.changed)
        ? {changed: r.changed, revision: r.revision, diff: Array.isArray(r.diff) ? r.diff.slice(0, 8) : []}
        : {}),
      ...(typeof r.path === 'string' ? {path: r.path} : {}),
    })
  }

  /** Execute inside the session queue. `nested` calls (from `run`) skip journaling. */
  async runInSession(
    def: AnyCommand,
    input: any,
    session: Session,
    request: RunRequest,
    nested: boolean,
  ): Promise<unknown> {
    const env = this.env(session, request)
    const invoke = async () => (def.run ? def.run(env, input) : session.evaluate(def.page!, input))
    const journaled = def.journal ?? !def.readOnly
    if (nested || !journaled) {
      const result = await invoke()
      if (!def.readOnly && !nested) await session.readState()
      return result
    }
    const {result, entry} = await session.mutate(def.name, input, invoke, {
      client: request.client,
      coalesce: request.coalesce,
    })
    const summary = {
      changed: entry?.changed ?? [],
      revision: session.journal.revision,
      diff: entry ? diffValues(entry.before, entry.after, 4, '', 24) : [],
      ...(entry?.merged ? {coalesced: true} : {}),
    }
    return result && typeof result === 'object' && !Array.isArray(result)
      ? {...result, ...summary}
      : {result, ...summary}
  }

  env(session: Session | undefined, request: RunRequest): RunEnv {
    return {
      session: session as any,
      sessionName: request.session,
      cwd: request.cwd,
      client: request.client,
      page: (fn, input) => {
        if (!session) throw new ExhError('no_session', 'This command needs a session.')
        return session.evaluate(fn, input)
      },
      call: async (name, input) => {
        if (!session) throw new ExhError('no_session', 'This command needs a session.')
        const def = commandMap.get(name)
        if (!def) throw new ExhError('unknown_command', `Unknown command "${name}".`)
        if (def.scope !== 'session' || def.batchable === false)
          throw new ExhError('invalid_input', `${name} cannot run inside a batch.`)
        return this.runInSession(def, parseInput(def, input), session, request, true)
      },
      services: this,
    }
  }
}

export function parseInput(def: AnyCommand, input: unknown) {
  const parsed = def.input.safeParse(input ?? {})
  if (!parsed.success) {
    const issues = parsed.error.issues.map(i => `${i.path.join('.') || '(input)'}: ${i.message}`)
    throw new ExhError(
      'invalid_input',
      `Invalid input for ${def.name}: ${issues.join('; ')}`,
      `See \`exh describe ${def.name}\`.`,
      {issues},
    )
  }
  return parsed.data
}
