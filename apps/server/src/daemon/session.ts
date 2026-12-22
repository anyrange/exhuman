// One named session = one browser page hosting the editor + its journal.
// Commands on a session run one at a time; different sessions run concurrently.
import {lstat, mkdir, readFile, rename, rm, writeFile, readdir} from 'node:fs/promises'
import {join} from 'node:path'
import {EventEmitter} from 'node:events'
import type {
  EngineExportFormat,
  EngineHello,
  Preset,
  RenderRequest,
  RenderedImage,
  SheetRequest,
  TextureResolution,
} from '@exhuman/contracts'
import type * as Effect from 'effect/Effect'
import {ExhError, classifyPageError, pageErrorMessage} from '../errors.ts'
import {Journal, type JournalEntry, type RecordMeta, type State, diffValues, sameState, stateHash} from '../journal.ts'
import {paths} from '../paths.ts'
import type {EngineRpcClient, EngineRpcConnectionHandle, PendingEngineConnectionHandle} from '../rpc/EngineTransport.ts'
import {decodeJournal, encodeJournal, indexSchema, objectName, type ParkedIndex} from './parked-journal.ts'
import type {EngineHost} from './engine.ts'

export type SessionStatus = 'starting' | 'ready' | 'crashed' | 'closed' | 'parked'

export interface SessionMeta {
  name: string
  preset: string
  createdAt: string
  source?: string | undefined
  savedPath?: string | undefined
}

const READY_CHECK = `(() => {
  const loading = document.querySelector('#loading h2')
  if (loading && /could not open/i.test(loading.textContent)) return 'error:' + (document.querySelector('#loading span')?.textContent || loading.textContent)
  if (document.querySelector('.pack-message')) return 'error:' + document.querySelector('.pack-message').textContent.trim().slice(0, 300)
  if (window.exh && !window.exh.loading && document.documentElement.dataset.ready === 'true') return 'ready'
  return ''
})()`

// A parked read must finish with the same generation it opened. An edit, an idle park
// and a forget can overlap outside the editor queue. Other sessions have independent queues.
const diskQueues = new Map<string, Promise<unknown>>()

async function withDisk<T>(dir: string, fn: () => Promise<T>): Promise<T> {
  const key = dir.toLowerCase()
  const previous = diskQueues.get(key) ?? Promise.resolve()
  const run = previous.then(fn, fn)
  diskQueues.set(key, run)
  try {
    return await run
  } finally {
    if (diskQueues.get(key) === run) diskQueues.delete(key)
  }
}

function sessionDir(name: string) {
  if (!validSessionName(name)) throw new ExhError('invalid_input', 'Invalid session name.')
  return join(paths().sessions, name)
}

interface SavedSession {
  meta: SessionMeta
  state: State | null
  journal: Journal
}

async function readIndex(dir: string): Promise<ParkedIndex | SavedSession | null> {
  const bytes = await readFile(join(dir, 'session.json'), 'utf8').catch((error: NodeJS.ErrnoException) => {
    if (error.code === 'ENOENT') return null
    throw error
  })
  if (bytes === null) return null
  const data = JSON.parse(bytes)
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('Invalid parked session.')
  if (data.version !== undefined) return indexSchema.parse(data)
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

export function validSessionName(name: string): boolean {
  return /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/.test(name)
}

/** Opt-in typed daemon <-> page Effect RPC transport behind EXH_ENGINE_RPC=1. */
export function engineRpcEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.EXH_ENGINE_RPC === '1' || env.EXH_ENGINE_RPC === 'true'
}

/** Headless engine entry page: editor.html by default, shell-free index.html behind EXH_ENGINE_HOST=1 or EXH_ENGINE_RPC=1. */
export function enginePageEntry(env: NodeJS.ProcessEnv = process.env): 'editor.html' | 'index.html' {
  return env.EXH_ENGINE_HOST === '1' || env.EXH_ENGINE_HOST === 'true' || engineRpcEnabled(env)
    ? 'index.html'
    : 'editor.html'
}

function jsonSafeState(state: State): Record<string, unknown> {
  return JSON.parse(JSON.stringify(state)) as Record<string, unknown>
}

/** Function source that can be evaluated as an expression in the page. */
export function functionSource(fn: Function): string {
  const src = fn.toString().trim()
  if (/^(async\s+)?(function\b|\(|[A-Za-z_$][\w$]*\s*=>)/.test(src)) return src
  // Method shorthand: `name(args) {` or `async name(args) {`
  return src.replace(/^(async\s+)?/, m => `${m}function `)
}

/** How long close() waits for queued work before it closes the page anyway. */
const CLOSE_WAIT_MS = 10_000

export class Session {
  name: string
  meta: SessionMeta
  status: SessionStatus = 'starting'
  journal: Journal
  events: EventEmitter
  lastUsed = Date.now()
  openedMs = 0
  /** Where the last page open spent its time: engine start (Vite + Chrome, 0 when warm), page load to the editor's ready signal, hook install + first state read. */
  openPhases = {engineMs: 0, pageMs: 0, hookMs: 0}
  crashReason = ''
  engineHello: EngineHello | null = null
  private engine: EngineHost
  private context: any = null
  private page: any = null
  private rpc: EngineRpcConnectionHandle | null = null
  private queue: Promise<unknown> = Promise.resolve()
  private pending = 0
  private log: (line: string) => void
  private lastState: State | null = null
  private objectIds = new WeakMap<object, string>()
  private viewport = {width: 1024, height: 1024}
  /** Latest preview-frame ticket per viewer (see frame()). */
  private frameTickets = new Map<string, number>()
  /** Set once close() is called: frames still waiting in the queue give up instead of drawing. */
  private closing = false

  constructor(
    name: string,
    meta: SessionMeta,
    engine: EngineHost,
    events: EventEmitter,
    log: (line: string) => void,
    journal = new Journal(),
    objectIds = new WeakMap<object, string>(),
  ) {
    this.name = name
    this.meta = meta
    this.engine = engine
    this.events = events
    this.log = log
    this.journal = journal
    this.objectIds = objectIds
  }

  get dir() {
    return sessionDir(this.name)
  }
  get busy() {
    return this.pending > 0
  }
  get state(): State | null {
    return this.lastState
  }
  get hasEngineRpc(): boolean {
    return this.rpc !== null && !this.rpc.isClosed()
  }

  emit(type: string, data: Record<string, unknown> = {}) {
    const hash = type === 'state.changed' && this.lastState ? {stateHash: stateHash(this.lastState)} : {}
    this.events.emit('event', {
      type,
      session: this.name,
      revision: this.journal.revision,
      at: new Date().toISOString(),
      ...hash,
      ...data,
    })
  }

  /** Serialize work on this session. */
  enqueue<T>(fn: () => Promise<T>): Promise<T> {
    this.pending += 1
    // Settle the caller only after the count drops, so info() right after an awaited job is idle.
    const run = this.queue.then(fn, fn).finally(() => {
      this.pending -= 1
      this.lastUsed = Date.now()
    })
    this.queue = run.catch(() => {})
    return run
  }

  // --- page lifecycle -----------------------------------------------------------

  async openPage(preset: string): Promise<void> {
    const t0 = Date.now()
    this.status = 'starting'
    const useRpc = engineRpcEnabled()
    const info = await this.engine.start()
    const transport = useRpc ? await this.engine.ensureTransport() : null
    const tPage = Date.now()
    let pendingRpc: PendingEngineConnectionHandle | null = null
    let rpcConn: EngineRpcConnectionHandle | null = null
    for (let attempt = 0; ; attempt++) {
      pendingRpc = null
      rpcConn = null
      await this.closePage()
      this.context = await this.engine.newContext()
      const page = await this.context.newPage()
      this.page = page
      const errors: string[] = []
      // Vite's dependency optimizer can invalidate modules during the first load
      // after a dependency change; notice it at once instead of waiting for the timeout.
      const STALE = /dynamically imported module|Outdated Optimize Dep/i
      let onStale = () => {}
      const staleSeen = new Promise<string>(resolve => {
        onStale = () => resolve('error:stale optimized dependencies')
      })
      page.on('pageerror', (e: Error) => {
        errors.push(e.message)
        this.log(`[${this.name}] pageerror ${e.message}`)
        if (STALE.test(e.message)) onStale()
      })
      page.on('console', (m: any) => {
        if (m.type() === 'error' && !m.text().startsWith('Failed to load resource'))
          this.log(`[${this.name}] console ${m.text().slice(0, 300)}`)
      })
      page.on('response', (r: any) => {
        if (r.status() < 400) return
        this.log(`[${this.name}] http ${r.status()} ${r.url().replace(info.url, '/').slice(0, 200)}`)
        if (r.status() === 504) {
          errors.push('Outdated Optimize Dep')
          onStale()
        }
      })
      page.on('crash', () => this.markCrashed('The editor page crashed (renderer process died).'))
      page.on('close', () => {
        if (this.status === 'ready' && this.page === page) this.markCrashed('The editor page closed unexpectedly.')
      })
      page.setDefaultTimeout(180000)
      try {
        if (transport) {
          const reg = await transport.register(this.name, {
            onDisconnect: reason => {
              if (this.status === 'ready' && this.rpc === rpcConn) {
                this.markCrashed(`The engine RPC channel closed unexpectedly: ${reason}`)
              }
            },
          })
          pendingRpc = reg
          await page.addInitScript((cfg: unknown) => {
            ;(globalThis as {__EXH_ENGINE_RPC__?: unknown}).__EXH_ENGINE_RPC__ = cfg
          }, reg.bootstrap)
        }
        await page.goto(`${info.url}${enginePageEntry()}?qa=1&preset=${encodeURIComponent(preset)}`)
      } catch (error) {
        await pendingRpc?.cancel().catch(() => {})
        await this.closePage()
        throw error
      }
      let result = ''
      try {
        result = await Promise.race([
          page
            .waitForFunction(READY_CHECK, null, {timeout: 180000, polling: 50})
            .then((handle: any) => handle.jsonValue()),
          staleSeen,
        ])
      } catch (error) {
        result = 'error:' + (errors.at(-1) || (error as Error).message)
      }
      // A first start can race Vite's dependency optimizer ("Outdated Optimize Dep"); reload once it settles.
      const stale = errors.some(e => STALE.test(e))
      if (result === 'ready') break
      await pendingRpc?.cancel().catch(() => {})
      pendingRpc = null
      if (stale && attempt < 2) {
        this.log(`[${this.name}] reloading after stale optimized deps`)
        continue
      }
      await this.closePage()
      const message = result.replace(/^error:/, '')
      if (/character files|Install|prepar/i.test(message)) {
        throw new ExhError(
          'setup_required',
          `The editor could not load the character: ${message}`,
          'Run `exh setup --accept-terms`, then `exh setup --check`.',
          undefined,
          {kind: 'setup', reason: message},
        )
      }
      throw new ExhError('engine_error', `The editor failed to start: ${message}`)
    }
    const tHook = Date.now()
    if (pendingRpc) {
      try {
        rpcConn = await pendingRpc.awaitConnected(30_000)
        this.rpc = rpcConn
        this.engineHello = rpcConn.hello
      } catch (error) {
        await pendingRpc.cancel().catch(() => {})
        await this.closePage()
        throw error
      }
    } else {
      await this.page.evaluate(
        `import('/src/automation/headless.ts').then(m => { m.install(window.exh); return true })`,
      )
    }
    this.status = 'ready'
    this.crashReason = ''
    this.lastState = await this.readState()
    this.openedMs = Date.now() - t0
    this.openPhases = {engineMs: tPage - t0, pageMs: tHook - tPage, hookMs: Date.now() - tHook}
  }

  private markCrashed(reason: string) {
    if (this.status === 'closed' || this.status === 'crashed') return
    this.status = 'crashed'
    this.crashReason = reason
    this.log(`[${this.name}] ${reason}`)
    this.emit('session.crashed', {reason})
  }

  async closePage() {
    const rpc = this.rpc
    this.rpc = null
    this.engineHello = null
    await rpc?.close().catch(() => {})
    const context = this.context
    this.page = null
    this.context = null
    await context?.close().catch(() => {})
  }

  /**
   * Close the page after the work already queued, so a frame or command in flight never sees its
   * page vanish. A page that hangs must not keep the session open, so wait at most CLOSE_WAIT_MS.
   */
  async close() {
    if (this.status === 'closed') return
    this.closing = true
    const shut = async () => {
      if (this.status === 'closed') return
      this.status = 'closed'
      await this.closePage()
    }
    let timer: ReturnType<typeof setTimeout> | undefined
    const late = await Promise.race([
      this.enqueue(shut).then(
        () => false,
        () => false,
      ),
      new Promise<boolean>(resolve => (timer = setTimeout(() => resolve(true), CLOSE_WAIT_MS))),
    ])
    clearTimeout(timer)
    if (late) {
      this.log(`[${this.name}] closing without waiting for its queue, which is still busy after ${CLOSE_WAIT_MS} ms`)
      await shut()
    }
    this.emit('session.closed')
  }

  private ensureLive() {
    if (this.status === 'crashed') {
      throw new ExhError(
        'page_crashed',
        `Session "${this.name}" lost its editor page: ${this.crashReason}`,
        `Run \`exh session.open ${this.name}\` to reopen it from its last journaled state (revision ${this.journal.revision}).`,
        undefined,
        {kind: 'crash', session: this.name, reason: this.crashReason},
      )
    }
    if (this.status === 'closed' || !this.page)
      throw new ExhError(
        'no_session',
        `Session "${this.name}" is not open.`,
        'Open it with `exh session.open`.',
        undefined,
        {kind: 'session', session: this.name, reason: 'notOpen'},
      )
  }

  // --- page calls -----------------------------------------------------------------

  async evaluate<T>(fn: Function | string, input?: unknown): Promise<T> {
    this.ensureLive()
    const source = typeof fn === 'string' ? fn : functionSource(fn)
    try {
      return await this.page.evaluate(
        async ([src, arg]: [string, unknown]) => {
          // eslint-disable-next-line no-eval
          const f = (0, eval)('(' + src + ')')
          return await f((window as any).exhuman, arg)
        },
        [source, input],
      )
    } catch (error) {
      if (this.status === 'crashed') this.ensureLive()
      throw classifyPageError(pageErrorMessage(error))
    }
  }

  /** Invoke a typed EngineRpcs operation on this session's active RPC channel. */
  async callEngineRpc<A, E>(fn: (client: EngineRpcClient) => Effect.Effect<A, E>): Promise<A> {
    this.ensureLive()
    const rpc = this.rpc
    if (!rpc) {
      throw new ExhError('unavailable', `Session "${this.name}" is not connected over EngineRpcs.`)
    }
    try {
      return await rpc.call(fn)
    } catch (error) {
      if (this.status === 'crashed') this.ensureLive()
      throw error
    }
  }

  async waitIdle(): Promise<void> {
    if (this.rpc) {
      await this.callEngineRpc(client => client['Engine.Idle']())
      return
    }
    await this.evaluate((h: any) => h.idle())
  }

  async readState(): Promise<State> {
    const state = this.rpc
      ? ((await this.callEngineRpc(client => client['Document.Get']())).state as State)
      : await this.evaluate<State>((h: any) => h.snapshot())
    this.lastState = state
    return state
  }

  async restoreState(state: State): Promise<void> {
    if (this.rpc) {
      await this.callEngineRpc(client => client['Document.Restore']({state: jsonSafeState(state)}))
    } else {
      await this.evaluate((h: any, s: any) => h.restore(s), state)
    }
    const now = await this.readState()
    if (!sameState(now, state)) {
      const diff = diffValues(state, now, 5, '', 8)
      this.log(`[${this.name}] restore mismatch ${JSON.stringify(diff)}`)
      throw new ExhError('engine_error', 'The editor did not reproduce the stored state exactly.', undefined, {diff})
    }
  }

  async resetPreset(preset: Preset): Promise<void> {
    if (this.rpc) {
      await this.callEngineRpc(client => client['Document.Reset']({preset}))
      return
    }
    await this.evaluate(async (h: any, key: string) => {
      const engine = await h.modules.engineFor('epic')
      const state = h.modules.stateFor(key, 'epic', engine.library)
      await h.replace(state, {fit: true, keep: false})
    }, preset)
  }

  async saveProject(): Promise<{name: string; bytes: Uint8Array}> {
    if (this.rpc) {
      return await this.callEngineRpc(client => client['Project.Save']())
    }
    const project = (await this.evaluate((h: any) => h.saveProject())) as {name: string; base64: string}
    const name = (project.name || 'character').replace(/[^\w.-]+/g, '-').toLowerCase() + '.exhuman'
    return {name, bytes: Buffer.from(project.base64, 'base64')}
  }

  async openProject(bytes: Uint8Array): Promise<void> {
    if (this.rpc) {
      await this.callEngineRpc(client => client['Project.Open']({bytes}))
      return
    }
    await this.evaluate((h: any, b64: string) => h.openProject(b64), Buffer.from(bytes).toString('base64'))
  }

  async renderStill(request: RenderRequest): Promise<RenderedImage> {
    if (this.rpc) {
      return await this.callEngineRpc(client => client['Render.Still'](request))
    }
    const result = (await this.evaluate(
      async (h: any, o: any) => ({
        ...(await h.render(o)),
        settling: !!h.ctx.stage?.figure?.studio?.settling,
      }),
      request,
    )) as {width: number; height: number; base64: string; camera: RenderedImage['camera']; settling: boolean}
    return {
      image: {
        format: request.format,
        width: result.width,
        height: result.height,
        bytes: Buffer.from(result.base64, 'base64'),
      },
      camera: result.camera,
      settling: result.settling,
    }
  }

  async renderSheet(request: SheetRequest): Promise<{width: number; height: number; bytes: Uint8Array}> {
    if (this.rpc) {
      const image = await this.callEngineRpc(client => client['Render.Sheet'](request))
      return {width: image.width, height: image.height, bytes: image.bytes}
    }
    const tiles = request.tiles.map(tile => ({
      label: tile.label,
      base64: Buffer.from(tile.image.bytes).toString('base64'),
    }))
    const sheet = (await this.evaluate((h: any, o: any) => h.sheet(o.tiles, o), {
      tiles,
      columns: request.columns,
      tileWidth: request.tileWidth,
      tileHeight: request.tileHeight,
    })) as {width: number; height: number; base64: string}
    return {width: sheet.width, height: sheet.height, bytes: Buffer.from(sheet.base64, 'base64')}
  }

  async exportFile(
    format: EngineExportFormat,
    resolution?: typeof TextureResolution.Type,
  ): Promise<{name: string; bytes: Uint8Array; notices: string[]}> {
    if (this.rpc) {
      const file = await this.callEngineRpc(client =>
        client['Export.File']({format, ...(resolution !== undefined ? {resolution} : {})}),
      )
      return {name: file.name, bytes: file.bytes, notices: [...file.notices]}
    }
    if (format === 'animation') {
      const rigged = await this.evaluate((h: any) => !!h.ctx.s.rig)
      if (!rigged)
        throw new ExhError(
          'unavailable',
          "Animation export needs a character rig, which is built in the editor's Pose → Rig step.",
          'Use export glb for a rigged model in the current pose.',
        )
    }
    const file = (await this.evaluate(
      (h: any, o: any) => h.exportFile(o.format === 'glb' ? 'glb' : o.format, {resolution: o.resolution}),
      {format, resolution},
    )) as {name: string; base64: string; notices?: string[]}
    return {name: file.name, bytes: Buffer.from(file.base64, 'base64'), notices: file.notices ?? []}
  }

  async setViewport(width: number, height: number) {
    this.ensureLive()
    // Keep the CSS viewport modest; the drawing buffer is sized separately.
    const scale = Math.min(1, 1400 / Math.max(width, height))
    const size = {width: Math.max(64, Math.round(width * scale)), height: Math.max(64, Math.round(height * scale))}
    // Only the aspect matters (the drawing buffer is sized per render), so a
    // same-aspect request at another size (a low-res drag frame, then the
    // full-res settle frame) reuses the page as is instead of a ~100 ms resize.
    if (size.width * this.viewport.height === size.height * this.viewport.width) return
    await this.page.setViewportSize(size)
    this.viewport = size
    // Let the stage's ResizeObserver apply the new aspect before rendering.
    await this.page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => r(true)))))
  }

  // --- journaled execution ----------------------------------------------------

  /** Run a mutation as one journal step; roll back on failure. */
  async mutate<T>(
    command: string,
    input: unknown,
    fn: () => Promise<T>,
    meta: RecordMeta = {},
  ): Promise<{result: T; entry: (JournalEntry & {merged?: boolean}) | null}> {
    this.ensureLive()
    const before = await this.readState()
    let result: T
    try {
      result = await fn()
    } catch (error) {
      await this.rollback(before)
      throw error
    }
    const after = await this.readState()
    const entry = this.journal.record(command, input, before, after, meta)
    if (entry) {
      await this.persist()
      this.emit('state.changed', {
        command,
        changed: entry.changed,
        client: meta.client ?? null,
        ...(entry.merged ? {merged: true} : {}),
      })
    }
    return {result, entry}
  }

  private async rollback(before: State) {
    if (this.status !== 'ready') return
    try {
      const now = await this.readState()
      if (!sameState(now, before)) {
        await this.restoreState(before)
        this.log(`[${this.name}] rolled back a failed command`)
      }
    } catch (error) {
      this.log(`[${this.name}] rollback failed: ${(error as Error).message}`)
    }
  }

  /**
   * Latest-wins preview frames. Each viewer (one browser tab) holds a ticket;
   * a frame request that is still queued behind other work when a newer one
   * from the same viewer arrives is dropped (returns null) instead of rendering
   * a stale camera.
   */
  async frame<T>(viewer: string, render: () => Promise<T>): Promise<T | null> {
    const ticket = (this.frameTickets.get(viewer) ?? 0) + 1
    this.frameTickets.set(viewer, ticket)
    if (this.frameTickets.size > 64) this.frameTickets.delete(this.frameTickets.keys().next().value!)
    return this.enqueue(async () => {
      if (this.closing || this.frameTickets.get(viewer) !== ticket) return null
      return render()
    })
  }

  async undo(steps = 1, client?: string) {
    const done: JournalEntry[] = []
    for (let i = 0; i < steps; i++) {
      const entry = this.journal.takeUndo()
      if (!entry) break
      try {
        await this.restoreState(entry.before)
      } catch (error) {
        this.journal.revertUndo(entry)
        throw error
      }
      done.push(entry)
    }
    if (done.length) {
      await this.persist()
      this.emit('state.changed', {command: 'undo', changed: done.flatMap(e => e.changed), client: client ?? null})
    }
    return done
  }

  async redo(steps = 1, client?: string) {
    const done: JournalEntry[] = []
    for (let i = 0; i < steps; i++) {
      const entry = this.journal.takeRedo()
      if (!entry) break
      try {
        await this.restoreState(entry.after)
      } catch (error) {
        this.journal.revertRedo(entry)
        throw error
      }
      done.push(entry)
    }
    if (done.length) {
      await this.persist()
      this.emit('state.changed', {command: 'redo', changed: done.flatMap(e => e.changed), client: client ?? null})
    }
    return done
  }

  // --- persistence ------------------------------------------------------------------

  async persist() {
    const dir = this.dir
    if (this.status === 'closed') throw new Error('Cannot persist a closed session.')
    await withDisk(dir, async () => {
      if (this.status === 'closed') throw new Error('Cannot persist a closed session.')
      const objects = join(dir, 'objects')
      await mkdir(dir, {recursive: true, mode: 0o700})
      if (!(await lstat(dir)).isDirectory()) throw new Error('Invalid parked session directory.')
      await mkdir(objects, {recursive: true, mode: 0o700})
      if (!(await lstat(objects)).isDirectory()) {
        throw new Error('Invalid parked session directory.')
      }
      const names = new Set(
        (await readdir(objects, {withFileTypes: true}))
          .filter(e => e.isFile() && objectName.test(e.name))
          .map(e => e.name),
      )
      const {index, pending, reachable} = encodeJournal(this.meta, this.lastState, this.journal, names, this.objectIds)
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
        await rm(join(objects, id)).catch((error: unknown) =>
          this.log(`[${this.name}] journal cleanup: ${String(error)}`),
        )
        if (--budget === 0) break
      }
    })
  }

  static async load(name: string, ids?: WeakMap<object, string>): Promise<SavedSession | null> {
    const dir = sessionDir(name)
    return withDisk(dir, async () => {
      const data = await readIndex(dir)
      if (!data || !('version' in data)) return data
      return decodeJournal(data, id => readFile(join(dir, 'objects', id), 'utf8'), ids)
    })
  }

  /** Listing a parked session only needs its index. */
  static async parked(name: string) {
    const dir = sessionDir(name)
    const data = await withDisk(dir, () => readIndex(dir))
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

  static async stored(): Promise<string[]> {
    try {
      const names = await readdir(paths().sessions)
      return names.filter(validSessionName)
    } catch {
      return []
    }
  }

  static async forget(name: string) {
    const dir = sessionDir(name)
    await withDisk(dir, () => rm(dir, {recursive: true, force: true}))
  }

  /** `inside` is true when called from a command already running on this session's queue. */
  info({inside = false}: {inside?: boolean} = {}) {
    const state = this.lastState as any
    return {
      name: this.name,
      status: this.status,
      busy: this.pending - (inside ? 1 : 0) > 0,
      queued: Math.max(0, this.pending - (inside ? 1 : 0)),
      preset: this.meta.preset,
      characterName: state?.name ?? null,
      revision: this.journal.revision,
      undo: this.journal.undo.length,
      redo: this.journal.redo.length,
      snapshots: [...this.journal.snapshots.keys()],
      stateHash: state ? stateHash(state) : null,
      createdAt: this.meta.createdAt,
      lastUsed: new Date(this.lastUsed).toISOString(),
      openMs: this.openedMs,
      openPhases: this.openPhases,
      source: this.meta.source ?? null,
      savedPath: this.meta.savedPath ?? null,
      crashReason: this.crashReason || undefined,
    }
  }
}
