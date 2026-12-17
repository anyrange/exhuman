// Shared plumbing for the exhuman benchmark suite: statistics, an isolated
// daemon harness (its own EXH_HOME and ports, the same installed asset pack),
// HTTP / CLI clients that time every call at the client, process memory, and
// output guards (PNG decoded and checked non-blank, GLB parsed).
import {execFile, spawn} from 'node:child_process'
import {existsSync} from 'node:fs'
import {mkdir, readFile, rm, symlink, writeFile, lstat} from 'node:fs/promises'
import {homedir} from 'node:os'
import {join} from 'node:path'
import {inflateSync} from 'node:zlib'
import {fileURLToPath} from 'node:url'
import {inspectGlb, type GlbSummary} from '../apps/server/src/glb.ts'

export const repo = fileURLToPath(new URL('../', import.meta.url))
export const bin = join(repo, 'apps', 'server', 'bin', 'exh.mjs')

// --- statistics ------------------------------------------------------------------

export interface Stat {
  n: number
  p50: number
  p95: number
  min: number
  max: number
  mean: number
}

/** Nearest-rank percentiles over the measured samples (warm-ups excluded by the caller). */
export function stats(samples: number[]): Stat {
  const s = [...samples].sort((a, b) => a - b)
  const rank = (p: number) => s[Math.min(s.length - 1, Math.max(0, Math.ceil(p * s.length) - 1))]!
  const r = (v: number) => Math.round(v * 10) / 10
  if (!s.length) return {n: 0, p50: NaN, p95: NaN, min: NaN, max: NaN, mean: NaN}
  return {
    n: s.length,
    p50: r(rank(0.5)),
    p95: r(rank(0.95)),
    min: r(s[0]!),
    max: r(s.at(-1)!),
    mean: r(s.reduce((a, b) => a + b, 0) / s.length),
  }
}

export interface Measured {
  /** Client wall clock per call (ms). */
  client: Stat
  /** Daemon-side time per call (X-Exh-Ms / X-Exh-Frame-Ms), when exposed. */
  server?: Stat
  warmup: number
  extra?: Record<string, unknown>
}

export interface Sample {
  ms: number
  serverMs?: number
}

/** Run `fn` warmup + n times; discard the warm-ups. `fn` returns its own timing. */
export async function bench(
  fn: (i: number) => Promise<Sample>,
  {n, warmup = 2}: {n: number; warmup?: number},
): Promise<Measured> {
  for (let i = 0; i < warmup; i++) await fn(-1 - i)
  const client: number[] = [],
    server: number[] = []
  for (let i = 0; i < n; i++) {
    const s = await fn(i)
    client.push(s.ms)
    if (s.serverMs !== undefined) server.push(s.serverMs)
  }
  return {client: stats(client), ...(server.length === client.length ? {server: stats(server)} : {}), warmup}
}

export const now = () => performance.now()
export const sleep = (ms: number) => new Promise(r => setTimeout(r, ms))

// --- the daemon harness ----------------------------------------------------------

export interface DaemonInfo {
  pid: number
  port: number
  token: string
  url: string
}

export class BenchError extends Error {
  body: unknown
  constructor(message: string, body?: unknown) {
    super(message)
    this.body = body
  }
}

/**
 * An isolated exhuman daemon: its own EXH_HOME (sessions, renders, exports,
 * daemon.json) whose `assets` is a symlink to the installed pack, and its own
 * daemon / Vite ports, so the person's default daemon and sessions are untouched.
 */
export class Daemon {
  home: string
  port: number
  vitePort: number
  extraEnv: Record<string, string>
  info: DaemonInfo | null = null

  constructor(
    home: string,
    {port = 5980, vitePort = 5990, env = {}}: {port?: number; vitePort?: number; env?: Record<string, string>} = {},
  ) {
    this.home = home
    this.port = port
    this.vitePort = vitePort
    this.extraEnv = env
  }

  env(extra: Record<string, string> = {}): NodeJS.ProcessEnv {
    const env: NodeJS.ProcessEnv = {
      ...process.env,
      EXH_HOME: this.home,
      EXH_PORT: String(this.port),
      EXH_VITE_PORT: String(this.vitePort),
      ...this.extraEnv,
      ...extra,
    }
    delete env.EXH_SESSION
    // A long bench must not be cut short by the idle timers.
    env.EXH_SESSION_IDLE = '0'
    env.EXH_DAEMON_IDLE = '0'
    return env
  }

  /** Create the home with `assets` → the real asset pack (read-only use). */
  async prepare(assets: string) {
    await mkdir(this.home, {recursive: true, mode: 0o700})
    const link = join(this.home, 'assets')
    const existing = await lstat(link).catch(() => null)
    if (!existing) await symlink(assets, link)
  }

  async readInfo(): Promise<DaemonInfo | null> {
    try {
      return JSON.parse(await readFile(join(this.home, 'daemon.json'), 'utf8'))
    } catch {
      return null
    }
  }

  async alive(): Promise<boolean> {
    const info = await this.readInfo()
    if (!info) return false
    try {
      const res = await fetch(`${info.url}/v1/health`, {signal: AbortSignal.timeout(1000)})
      const data = (await res.json()) as {pid?: number}
      return data.pid === info.pid
    } catch {
      return false
    }
  }

  async connect(): Promise<DaemonInfo> {
    if (this.info && (await this.alive())) return this.info
    this.info = await this.readInfo()
    if (!this.info || !(await this.alive())) throw new BenchError('bench daemon is not running')
    return this.info
  }

  /** Run the real `exh` CLI as a fresh process; wall clock includes Node start-up. */
  cli(
    args: string[],
    {stdin, env = {}, cwd}: {stdin?: string; env?: Record<string, string>; cwd?: string} = {},
  ): Promise<{ms: number; code: number; json: any; stdout: string}> {
    return new Promise(resolve => {
      const t0 = now()
      const child = execFile(
        process.execPath,
        [bin, '--json', '--compact', ...args],
        {maxBuffer: 256 << 20, env: this.env(env), cwd: cwd ?? repo},
        (error, stdout) => {
          const ms = now() - t0
          let json: any = null
          try {
            json = JSON.parse(stdout)
          } catch {
            json = {raw: stdout.slice(0, 500)}
          }
          resolve({ms, code: error ? Number((error as any).code ?? 1) : 0, json, stdout})
        },
      )
      if (stdin !== undefined) {
        child.stdin!.write(stdin)
        child.stdin!.end()
      }
    })
  }

  async cliOk(args: string[], options?: Parameters<Daemon['cli']>[1]) {
    const r = await this.cli(args, options)
    if (r.code !== 0 || r.json?.error)
      throw new BenchError(`exh ${args.join(' ')} failed: ${JSON.stringify(r.json).slice(0, 400)}`, r.json)
    return r
  }

  /** POST /v1/run on a kept-alive connection (Node's fetch pools connections). */
  async run(
    command: string,
    input: unknown = {},
    session?: string,
    {includeImage = false} = {},
  ): Promise<{ms: number; serverMs: number; result: any}> {
    const info = await this.connect()
    const t0 = now()
    const res = await fetch(`${info.url}/v1/run`, {
      method: 'POST',
      headers: {'Content-Type': 'application/json', Authorization: `Bearer ${info.token}`},
      body: JSON.stringify({command, input, session, includeImage, client: 'bench', cwd: this.home}),
    })
    const data = (await res.json()) as any
    const ms = now() - t0
    if (data.error) throw new BenchError(`${command} failed: ${data.error.code}: ${data.error.message}`, data.error)
    return {ms, serverMs: Number(res.headers.get('x-exh-ms') ?? NaN), result: data.result}
  }

  async frame(
    session: string,
    body: Record<string, unknown>,
  ): Promise<{ms: number; serverMs: number; status: number; bytes: Buffer; type: string}> {
    const info = await this.connect()
    const t0 = now()
    const res = await fetch(`${info.url}/v1/sessions/${session}/frame`, {
      method: 'POST',
      headers: {'Content-Type': 'application/json', Authorization: `Bearer ${info.token}`},
      body: JSON.stringify(body),
    })
    const bytes = Buffer.from(await res.arrayBuffer())
    const ms = now() - t0
    if (res.status >= 400) throw new BenchError(`frame failed: ${res.status} ${bytes.toString('utf8', 0, 300)}`)
    return {
      ms,
      serverMs: Number(res.headers.get('x-exh-frame-ms') ?? NaN),
      status: res.status,
      bytes,
      type: res.headers.get('content-type') ?? '',
    }
  }

  /** Start the daemon through the CLI (`daemon.status --gpu false` spawns it). */
  async start(): Promise<number> {
    const r = await this.cliOk(['daemon.status', '--gpu', 'false'])
    this.info = await this.readInfo()
    return r.ms
  }

  async stop() {
    const info = await this.readInfo()
    if (!info) return
    const pid = info.pid
    try {
      await fetch(`${info.url}/v1/shutdown`, {
        method: 'POST',
        headers: {Authorization: `Bearer ${info.token}`},
        signal: AbortSignal.timeout(5000),
      })
    } catch {}
    const deadline = Date.now() + 30000
    while (Date.now() < deadline && pidAlive(pid)) await sleep(100)
    if (pidAlive(pid)) {
      try {
        process.kill(pid, 'SIGKILL')
      } catch {}
    }
    await rm(join(this.home, 'daemon.json'), {force: true})
    this.info = null
    // Let Chrome's helpers exit and free the ports.
    await sleep(500)
  }
}

export function pidAlive(pid: number): boolean {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

// --- process memory ---------------------------------------------------------------

interface Proc {
  pid: number
  ppid: number
  rssKb: number
  command: string
}

async function processes(): Promise<Proc[]> {
  const out = await new Promise<string>((resolve, reject) =>
    execFile('ps', ['-axo', 'pid=,ppid=,rss=,command='], {maxBuffer: 64 << 20}, (e, s) => (e ? reject(e) : resolve(s))),
  )
  return out
    .split('\n')
    .filter(Boolean)
    .map(line => {
      const m = line.trim().match(/^(\d+)\s+(\d+)\s+(\d+)\s+(.*)$/)!
      return {pid: Number(m[1]), ppid: Number(m[2]), rssKb: Number(m[3]), command: m[4]!}
    })
}

/** macOS phys_footprint (includes GPU/IOAccelerator memory, which RSS misses). Null elsewhere. */
async function footprintMb(pid: number): Promise<number | null> {
  if (process.platform !== 'darwin') return null
  return new Promise(resolve =>
    execFile('footprint', ['-f', 'bytes', '-p', String(pid)], (e, s) => {
      const m = !e && s.match(/Footprint:\s*([\d.]+)\s*B/)
      resolve(m ? Math.round(Number(m[1]) / 1048576) : null)
    }),
  )
}

export interface Memory {
  daemonRssMb: number
  daemonFootprintMb: number | null
  /** Vite's esbuild service and other non-Chrome children of the daemon. */
  helpersRssMb: number
  chrome: {
    browserRssMb: number
    gpuRssMb: number
    gpuFootprintMb: number | null
    renderers: number
    rendererRssMb: number
    rendererFootprintMb: number | null
    otherRssMb: number
  }
  totalRssMb: number
  totalFootprintMb: number | null
}

/** Memory of the daemon process tree: node (Vite in-process) + Chrome (browser, GPU, renderers). */
export async function memory(daemonPid: number): Promise<Memory> {
  const all = await processes()
  const kids = (pid: number) => all.filter(p => p.ppid === pid)
  const tree = (pid: number): Proc[] => kids(pid).flatMap(p => [p, ...tree(p.pid)])
  const daemon = all.find(p => p.pid === daemonPid)
  const children = kids(daemonPid)
  const chrome = children.find(p => /Google Chrome|chrom/i.test(p.command) && !/--type=/.test(p.command))
  const helpers = children.filter(p => p !== chrome).flatMap(p => [p, ...tree(p.pid)])
  const chromeTree = chrome ? tree(chrome.pid) : []
  const gpu = chromeTree.filter(p => /--type=gpu-process/.test(p.command))
  const renderers = chromeTree.filter(p => /--type=renderer/.test(p.command))
  const other = chromeTree.filter(p => !gpu.includes(p) && !renderers.includes(p))
  const mb = (list: Proc[]) => Math.round(list.reduce((a, p) => a + p.rssKb, 0) / 1024)
  const fp = async (list: Proc[]) => {
    const values = await Promise.all(list.map(p => footprintMb(p.pid)))
    return values.some(v => v === null) ? null : values.reduce((a, b) => a! + b!, 0)
  }
  const [daemonFp, gpuFp, rendererFp, browserFp, otherFp, helperFp] = await Promise.all([
    daemon ? footprintMb(daemon.pid) : null,
    fp(gpu),
    fp(renderers),
    chrome ? footprintMb(chrome.pid) : 0,
    fp(other),
    fp(helpers),
  ])
  const chromeMem = {
    browserRssMb: chrome ? mb([chrome]) : 0,
    gpuRssMb: mb(gpu),
    gpuFootprintMb: gpuFp,
    renderers: renderers.length,
    rendererRssMb: mb(renderers),
    rendererFootprintMb: rendererFp,
    otherRssMb: mb(other),
  }
  const parts = [daemonFp, gpuFp, rendererFp, browserFp, otherFp, helperFp]
  return {
    daemonRssMb: daemon ? mb([daemon]) : 0,
    daemonFootprintMb: daemonFp,
    helpersRssMb: mb(helpers),
    chrome: chromeMem,
    totalRssMb: (daemon ? mb([daemon]) : 0) + mb(helpers) + (chrome ? mb([chrome]) : 0) + mb(chromeTree),
    totalFootprintMb: parts.some(v => v === null) ? null : parts.reduce((a, b) => a! + b!, 0),
  }
}

// --- output guards ------------------------------------------------------------------

export interface ImageCheck {
  width: number
  height: number
  bytes: number
  distinctColors: number
  lumaStd: number
  foreground: number
  subject: number
}

/** Decode an 8-bit RGB/RGBA PNG (what canvas.toDataURL writes). */
export function decodePng(buf: Buffer): {width: number; height: number; channels: number; data: Uint8Array} {
  if (buf.readUInt32BE(0) !== 0x89504e47) throw new BenchError('not a PNG')
  let off = 8,
    width = 0,
    height = 0,
    depth = 0,
    type = 0,
    interlace = 0
  const idat: Buffer[] = []
  while (off < buf.length) {
    const len = buf.readUInt32BE(off),
      kind = buf.toString('ascii', off + 4, off + 8),
      body = buf.subarray(off + 8, off + 8 + len)
    if (kind === 'IHDR') {
      width = body.readUInt32BE(0)
      height = body.readUInt32BE(4)
      depth = body[8]!
      type = body[9]!
      interlace = body[12]!
    } else if (kind === 'IDAT') idat.push(body)
    else if (kind === 'IEND') break
    off += 12 + len
  }
  if (depth !== 8 || (type !== 2 && type !== 6) || interlace)
    throw new BenchError(`unsupported PNG (depth ${depth}, type ${type}, interlace ${interlace})`)
  const channels = type === 6 ? 4 : 3,
    stride = width * channels
  const raw = inflateSync(Buffer.concat(idat))
  const data = new Uint8Array(height * stride)
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)]!,
      src = y * (stride + 1) + 1,
      dst = y * stride
    for (let x = 0; x < stride; x++) {
      const a = x >= channels ? data[dst + x - channels]! : 0,
        b = y ? data[dst - stride + x]! : 0,
        c = y && x >= channels ? data[dst - stride + x - channels]! : 0
      let v = raw[src + x]!
      if (filter === 1) v += a
      else if (filter === 2) v += b
      else if (filter === 3) v += (a + b) >> 1
      else if (filter === 4) {
        const p = a + b - c,
          pa = Math.abs(p - a),
          pb = Math.abs(p - b),
          pc = Math.abs(p - c)
        v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c
      }
      data[dst + x] = v & 255
    }
  }
  return {width, height, channels, data}
}

/**
 * A render is "working" when it is not a single colour and shows the character:
 * many distinct colours, real luminance variation, and ≥ 1 % "subject" pixels —
 * warm pixels (red clearly above blue: skin, hair, the default outfit) that the
 * cool grey-blue studio backdrop and floor never produce. A frame of the empty
 * backdrop fails this check (verified in the output section).
 */
export function checkPng(buf: Buffer, expect?: {width: number; height: number}): ImageCheck {
  const {width, height, channels, data} = decodePng(buf)
  if (expect && (width !== expect.width || height !== expect.height))
    throw new BenchError(`render is ${width}×${height}, expected ${expect.width}×${expect.height}`)
  const colors = new Set<number>()
  let sum = 0,
    sum2 = 0,
    fg = 0,
    warm = 0,
    count = 0
  const bg = [data[0]!, data[1]!, data[2]!]
  const step = Math.max(1, Math.floor((width * height) / 200000))
  for (let i = 0; i < width * height; i += step) {
    const o = i * channels,
      r = data[o]!,
      g = data[o + 1]!,
      b = data[o + 2]!
    colors.add((r << 16) | (g << 8) | b)
    const l = 0.2126 * r + 0.7152 * g + 0.0722 * b
    sum += l
    sum2 += l * l
    count++
    if (Math.abs(r - bg[0]!) + Math.abs(g - bg[1]!) + Math.abs(b - bg[2]!) > 24) fg++
    if (r > 50 && r - b > 20) warm++
  }
  const mean = sum / count
  const check = {
    width,
    height,
    bytes: buf.length,
    distinctColors: colors.size,
    lumaStd: Math.round(Math.sqrt(Math.max(0, sum2 / count - mean * mean)) * 10) / 10,
    foreground: Math.round((fg / count) * 1000) / 1000,
    subject: Math.round((warm / count) * 1000) / 1000,
  }
  if (check.distinctColors < 64 || check.lumaStd < 2 || check.subject < 0.01)
    throw new BenchError(`render looks blank: ${JSON.stringify(check)}`)
  return check
}

/**
 * JPEG/WebP frames are not decoded here: check the markers and that the frame is
 * clearly larger than a frame of the same size showing only the backdrop (`floor`).
 */
export function checkFrame(bytes: Buffer, type: string, width: number, height: number, floor: number) {
  if (type.includes('png')) return checkPng(bytes, {width, height})
  if (type.includes('jpeg')) {
    if (bytes[0] !== 0xff || bytes[1] !== 0xd8 || bytes.at(-2) !== 0xff || bytes.at(-1) !== 0xd9)
      throw new BenchError('frame is not a complete JPEG')
  }
  if (bytes.length < floor)
    throw new BenchError(
      `frame of ${bytes.length} bytes is no larger than an empty backdrop (floor ${Math.round(floor)})`,
    )
  return {bytes: bytes.length}
}

export async function checkGlbFile(path: string): Promise<GlbSummary> {
  const glb = inspectGlb(await readFile(path))
  if (glb.meshes < 1 || glb.primitives < 1) throw new BenchError(`GLB has no meshes: ${path}`)
  return glb
}

// --- environment ------------------------------------------------------------------

export async function machine() {
  const os = await import('node:os')
  const run = (cmd: string, args: string[]) =>
    new Promise<string>(resolve => execFile(cmd, args, (e, s) => resolve(e ? '' : s.trim())))
  const chromePath =
    process.platform === 'darwin' ? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' : 'google-chrome'
  return {
    cpu: os.cpus()[0]?.model ?? 'unknown',
    cores: os.cpus().length,
    memoryGb: Math.round(os.totalmem() / 2 ** 30),
    platform:
      process.platform === 'darwin'
        ? `macOS ${await run('sw_vers', ['-productVersion'])}`
        : `${os.type()} ${os.release()}`,
    arch: process.arch,
    node: process.version,
    chrome: await run(chromePath, ['--version']),
    commit: await run('git', ['-C', repo, 'rev-parse', '--short', 'HEAD']),
    dirty: (await run('git', ['-C', repo, 'status', '--porcelain', '--', 'apps', 'packages', 'bench'])).length > 0,
    branch: await run('git', ['-C', repo, 'rev-parse', '--abbrev-ref', 'HEAD']),
    loadAvgStart: os.loadavg().map(v => Math.round(v * 10) / 10),
  }
}

export function defaultAssets(): string {
  return join(process.env.EXH_HOME || join(homedir(), '.exhuman'), 'assets')
}

export async function assetsReady(assets: string): Promise<string | null> {
  if (!existsSync(assets)) return `no asset pack at ${assets} (run \`exh setup\`)`
  const {checkSetup} = await import('../apps/server/src/setup.ts')
  const previous = process.env.EXH_HOME
  process.env.EXH_HOME = join(assets, '..')
  try {
    const status = await checkSetup()
    return status.ready ? null : `character assets are not installed in ${assets} (run \`exh setup\`)`
  } catch (error) {
    return `setup check failed: ${(error as Error).message}`
  } finally {
    if (previous === undefined) delete process.env.EXH_HOME
    else process.env.EXH_HOME = previous
  }
}

export async function writeJson(path: string, value: unknown) {
  await writeFile(path, JSON.stringify(value, null, 2) + '\n')
}

/** Spawn a long-lived child (e.g. `exh mcp`) with the daemon's environment. */
export function spawnWithEnv(daemon: Daemon, args: string[]) {
  return spawn(process.execPath, args, {env: daemon.env(), cwd: repo, stdio: ['pipe', 'pipe', 'pipe']})
}

// --- results ------------------------------------------------------------------------

/** One measured line. `includes` states exactly what the client-side number covers. */
export interface Row {
  id: string
  label: string
  includes: string
  client?: Stat | undefined
  server?: Stat | undefined
  values?: Record<string, unknown> | undefined
}

export interface Table {
  title: string
  columns: string[]
  rows: (string | number)[][]
  note?: string
}

export interface SectionResult {
  id: string
  title: string
  rows: Row[]
  tables: Table[]
  notes: string[]
  seconds: number
  skipped?: string
  error?: string
}

export interface Ctx {
  d: Daemon
  quick: boolean
  /** Run artifacts (renders, GLBs, logs): outside the repository. */
  art: string
  assets: string
  N: {cheap: number; expensive: number; warmup: number}
  log: (line: string) => void
}

export function section(id: string, title: string): SectionResult {
  return {id, title, rows: [], tables: [], notes: [], seconds: 0}
}

/** Time one HTTP /v1/run call as a bench sample. */
export async function timed(
  d: Daemon,
  command: string,
  input: unknown,
  session?: string,
): Promise<Sample & {result: any}> {
  const r = await d.run(command, input, session)
  return {ms: r.ms, serverMs: r.serverMs, result: r.result}
}

export const HTTP =
  'HTTP POST /v1/run on a kept-alive connection, client wall clock (request write → JSON parsed); server = X-Exh-Ms (daemon: validation, session queue, page work, journal + persist)'
