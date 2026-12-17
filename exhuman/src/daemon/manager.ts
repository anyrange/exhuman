// Owns the engine host and all sessions, and executes commands from the spec.
import {EventEmitter} from 'node:events'
import {mkdir} from 'node:fs/promises'
import {dirname, isAbsolute, join, resolve} from 'node:path'
import {ExhError} from '../errors.ts'
import {diffValues} from '../journal.ts'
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
}

export class Manager {
  engine: EngineHost
  sessions = new Map<string, Session>()
  events = new EventEmitter()
  files = new Set<string>()
  log: (line: string) => void
  startedAt = Date.now()
  lastActivity = Date.now()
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

  async open(name: string, {preset = 'asian', replace = false, resume = true}: {preset?: string; replace?: boolean; resume?: boolean} = {}) {
    if (!validSessionName(name)) throw new ExhError('invalid_input', `Invalid session name "${name}".`, 'Use letters, digits, ".", "_" or "-" (max 64).')
    const live = this.sessions.get(name)
    if (live && (live.status === 'ready' || live.status === 'starting')) {
      if (!replace) throw new ExhError('session_exists', `Session "${name}" is already open.`, 'Use it directly, close it, or pass --replace true.')
    }
    if (live) await this.close(name)
    if (replace) await Session.forget(name)
    // Recovery source: the crashed page's last journaled state, else the parked copy on disk.
    let meta = {name, preset, createdAt: new Date().toISOString()} as Session['meta']
    let journal: Session['journal'] | undefined
    let state = null as Session['state']
    if (live?.status === 'crashed') {
      ({meta, journal} = live)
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
    if (!name) throw new ExhError('no_session', 'No session selected.', 'Pass --session <name> (or set EXH_SESSION), after `exh session.open --name <name>`.')
    const live = this.sessions.get(name)
    if (live && live.status === 'ready') return live
    if (live && live.status === 'starting') {
      const pending = this.opening.get(name)
      if (pending) return pending
    }
    if (live?.status === 'crashed') return live // commands report page_crashed with a hint
    const stored = await Session.load(name)
    if (!stored) throw new ExhError('no_session', `No session named "${name}".`, `Open one with \`exh session.open --name ${name}\`.`)
    const opening = this.open(name, {resume: true}).then(r => r.session).finally(() => this.opening.delete(name))
    this.opening.set(name, opening)
    return opening
  }

  async list() {
    const stored = await Session.stored()
    const rows = [...this.sessions.values()].map(s => s.info())
    for (const name of stored) {
      if (this.sessions.has(name)) continue
      const data = await Session.load(name)
      if (!data) continue
      rows.push({
        name, status: 'parked', busy: false, queued: 0, preset: data.meta.preset, characterName: (data.state as any)?.name ?? null,
        revision: data.journal.revision, undo: data.journal.undo.length, redo: data.journal.redo.length,
        snapshots: [...data.journal.snapshots.keys()], stateHash: null, createdAt: data.meta.createdAt,
        lastUsed: null as any, openMs: 0, source: data.meta.source ?? null, savedPath: data.meta.savedPath ?? null, crashReason: undefined,
      })
    }
    return rows
  }

  // --- files ------------------------------------------------------------------------

  async outputPath(kind: 'renders' | 'exports', session: string, out: string | undefined, cwd: string | undefined, fallback: string) {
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
    const def = commandMap.get(request.command)
    if (!def) throw new ExhError('unknown_command', `Unknown command "${request.command}".`, 'List commands with `exh describe`.')
    const input = parseInput(def, request.input)
    if (def.scope === 'local') throw new ExhError('invalid_input', `${def.name} runs in the CLI, not the daemon.`)
    if (def.scope === 'daemon') return def.run!(this.env(undefined, request), input)
    const session = await this.session(request.session)
    return session.enqueue(() => this.runInSession(def, input, session, request, false))
  }

  /** Execute inside the session queue. `nested` calls (from `run`) skip journaling. */
  async runInSession(def: AnyCommand, input: any, session: Session, request: RunRequest, nested: boolean): Promise<unknown> {
    const env = this.env(session, request)
    const invoke = async () => def.run ? def.run(env, input) : session.evaluate(def.page!, input)
    const journaled = def.journal ?? !def.readOnly
    if (nested || !journaled) {
      const result = await invoke()
      if (!def.readOnly && !nested) await session.readState()
      return result
    }
    const {result, entry} = await session.mutate(def.name, input, invoke)
    const summary = {
      changed: entry?.changed ?? [],
      revision: session.journal.revision,
      diff: entry ? diffValues(entry.before, entry.after, 4, '', 24) : [],
    }
    return result && typeof result === 'object' && !Array.isArray(result) ? {...result, ...summary} : {result, ...summary}
  }

  env(session: Session | undefined, request: RunRequest): RunEnv {
    return {
      session: session as any,
      sessionName: request.session,
      cwd: request.cwd,
      page: (fn, input) => {
        if (!session) throw new ExhError('no_session', 'This command needs a session.')
        return session.evaluate(fn, input)
      },
      call: async (name, input) => {
        if (!session) throw new ExhError('no_session', 'This command needs a session.')
        const def = commandMap.get(name)
        if (!def) throw new ExhError('unknown_command', `Unknown command "${name}".`)
        if (def.scope !== 'session' || def.batchable === false) throw new ExhError('invalid_input', `${name} cannot run inside a batch.`)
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
    throw new ExhError('invalid_input', `Invalid input for ${def.name}: ${issues.join('; ')}`, `See \`exh describe ${def.name}\`.`, {issues})
  }
  return parsed.data
}
