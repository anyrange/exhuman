// The golden gate: drive a fixed list of exh scenarios through a real daemon and
// compare state, body numbers, renders, GLB exports and project bundles with a
// stored baseline. It talks to the daemon only over its HTTP API, so the same
// harness checks any tree that ships an `exh` CLI.
//
//   node scripts/golden/golden.ts capture [--only a,b] [--fresh] [--exh path]
//   node scripts/golden/golden.ts check   [--only a,b] [--fresh] [--exh path]
//
// Goldens hold renders and geometry derived from the licensed character, so they
// live outside the checkout: $EXH_GOLDENS_DIR or ~/.exhuman/goldens/<gpu-key>/.
import {spawnSync} from 'node:child_process'
import {cpSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync} from 'node:fs'
import {homedir} from 'node:os'
import {dirname, join, resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {acquireGpuLock} from '../lib/gpu-lock.ts'
import {decodePng, diffPixels, sha256, summarizeGlb, unzip} from './formats.ts'

const here = dirname(fileURLToPath(import.meta.url))
const repoRoot = resolve(here, '../..')

interface Step {
  command: string
  input?: Record<string, unknown>
}
interface Scenario {
  name: string
  preset: string
  steps: Step[]
  checks: string[]
}
interface Spec {
  cameras: Record<string, Record<string, unknown>>
  scenarios: Scenario[]
}
interface DaemonFile {
  pid: number
  url: string
  token: string
}

const TOLERANCE = {
  /** |Δ| for body numbers (cm, degrees, percents). */
  number: 1e-4,
  /** A pixel differs when its largest channel moves by more than this (0..255). */
  pixelThreshold: 3,
  /** Share of differing pixels allowed per render. */
  pixelShare: 0.001,
  /** Mean channel difference allowed per render (0..255 units). */
  pixelMean: 0.5,
}

const args = process.argv.slice(2)
const mode = args[0]
const flag = (name: string) => args.includes(`--${name}`)
const option = (name: string) => {
  const i = args.indexOf(`--${name}`)
  return i >= 0 ? args[i + 1] : undefined
}

if (mode !== 'capture' && mode !== 'check') {
  console.error(
    'usage: golden.ts capture|check [--only a,b] [--fresh] [--keep] [--exh path/to/exh.mjs] [--allow-default-home]',
  )
  process.exit(2)
}

const defaultHome = join(homedir(), '.exhuman')
const home = resolve(process.env.EXH_HOME || defaultHome)
if (home === defaultHome && !flag('allow-default-home')) {
  console.error(
    "Refusing to drive the shared ~/.exhuman daemon. Set EXH_HOME to this worktree's home (see `vp run dev:env`), or pass --allow-default-home.",
  )
  process.exit(2)
}
const exh =
  (option('exh') && resolve(option('exh')!)) ??
  [join(repoRoot, 'apps/server/bin/exh.mjs'), join(repoRoot, 'exhuman/bin/exh.mjs')].find(path => existsSync(path))
if (!exh) throw new Error('Cannot find the exh CLI; pass --exh <path>.')
const goldensRoot = resolve(process.env.EXH_GOLDENS_DIR || join(defaultHome, 'goldens'))
const spec = JSON.parse(readFileSync(join(here, 'scenarios.json'), 'utf8')) as Spec
const only = option('only')?.split(',')
const scenarios = spec.scenarios.filter(s => !only || only.includes(s.name))

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms))

function readDaemon(): DaemonFile | undefined {
  try {
    return JSON.parse(readFileSync(join(home, 'daemon.json'), 'utf8')) as DaemonFile
  } catch {
    return undefined
  }
}

async function healthy(d: DaemonFile) {
  try {
    return (await fetch(`${d.url}/v1/health`, {signal: AbortSignal.timeout(2000)})).ok
  } catch {
    return false
  }
}

const pidAlive = (pid: number) => {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

async function stopDaemon() {
  const d = readDaemon()
  if (!d || !(await healthy(d))) return
  console.error(`golden: stopping daemon pid ${d.pid} in ${home}`)
  await fetch(`${d.url}/v1/shutdown`, {method: 'POST', headers: {authorization: `Bearer ${d.token}`}}).catch(() => {})
  for (let i = 0; i < 150 && pidAlive(d.pid); i++) await sleep(200)
}

let startedHere = false

async function startDaemon(): Promise<DaemonFile> {
  const existing = readDaemon()
  if (existing && (await healthy(existing))) return existing
  startedHere = true
  const result = spawnSync(process.execPath, [exh!, 'daemon.status'], {env: process.env, encoding: 'utf8'})
  if (result.status !== 0) throw new Error(`exh daemon.status failed: ${result.stderr || result.stdout}`)
  const d = readDaemon()
  if (!d || !(await healthy(d))) throw new Error('The daemon did not start; see its log in EXH_HOME.')
  return d
}

let daemon: DaemonFile

async function call(command: string, session: string | undefined, input: Record<string, unknown> = {}) {
  const t0 = Date.now()
  const response = await fetch(`${daemon.url}/v1/run`, {
    method: 'POST',
    headers: {authorization: `Bearer ${daemon.token}`, 'content-type': 'application/json'},
    body: JSON.stringify({command, session, input, client: 'golden'}),
  })
  const body = (await response.json()) as {result?: any; error?: {code: string; message: string}}
  if (!response.ok) throw new Error(`${command} failed: ${body.error?.code} ${body.error?.message}`)
  return {result: body.result, ms: Number(response.headers.get('x-exh-ms')) || Date.now() - t0}
}

async function sessionState(session: string) {
  const response = await fetch(`${daemon.url}/v1/sessions/${session}/state`, {
    headers: {authorization: `Bearer ${daemon.token}`},
  })
  if (!response.ok) throw new Error(`state of ${session}: HTTP ${response.status}`)
  return response.json()
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const ISO_TIME = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d+)?Z$/

/** Canonical state: sorted keys, random ids replaced by their order of appearance, timestamps dropped. */
function normalize(value: unknown, ids = new Map<string, string>()): unknown {
  if (typeof value === 'string') {
    if (UUID.test(value)) {
      if (!ids.has(value)) ids.set(value, `id#${ids.size + 1}`)
      return ids.get(value)
    }
    return ISO_TIME.test(value) ? '<time>' : value
  }
  if (Array.isArray(value)) return value.map(item => normalize(item, ids))
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {}
    for (const key of Object.keys(value).sort()) {
      if (key === 'hairHistoryId') continue
      const mapped = UUID.test(key) ? (ids.get(key) ?? (ids.set(key, `id#${ids.size + 1}`), ids.get(key)!)) : key
      out[mapped] = normalize((value as Record<string, unknown>)[key], ids)
    }
    return out
  }
  return value
}

/** Paths where a and b differ; numbers within `tolerance` count as equal. */
function differences(a: unknown, b: unknown, tolerance = 0, path = '', out: string[] = []): string[] {
  if (out.length >= 12) return out
  if (typeof a === 'number' && typeof b === 'number') {
    if (!(Math.abs(a - b) <= tolerance) && !(Number.isNaN(a) && Number.isNaN(b)))
      out.push(`${path || '.'}: ${a} → ${b}`)
    return out
  }
  if (typeof a !== typeof b || Array.isArray(a) !== Array.isArray(b) || (a === null) !== (b === null)) {
    out.push(`${path || '.'}: ${JSON.stringify(a)?.slice(0, 80)} → ${JSON.stringify(b)?.slice(0, 80)}`)
    return out
  }
  if (a && typeof a === 'object') {
    const keys = new Set([...Object.keys(a), ...Object.keys(b as object)])
    for (const key of keys) differences((a as any)[key], (b as any)[key], tolerance, `${path}.${key}`, out)
    return out
  }
  if (a !== b) out.push(`${path || '.'}: ${JSON.stringify(a)?.slice(0, 80)} → ${JSON.stringify(b)?.slice(0, 80)}`)
  return out
}

async function runScenarios(outDir: string) {
  mkdirSync(join(outDir, 'renders'), {recursive: true})
  mkdirSync(join(outDir, 'files'), {recursive: true})
  const record: Record<string, any> = {}
  for (const scenario of scenarios) {
    const session = `golden-${scenario.name}`
    const t0 = Date.now()
    const timings: Record<string, number> = {}
    const checks: Record<string, unknown> = {}
    console.error(`golden: ${scenario.name}`)
    timings['session.open'] = (
      await call('session.open', undefined, {name: session, preset: scenario.preset, replace: true})
    ).ms
    for (const [i, step] of scenario.steps.entries()) {
      timings[`${i}:${step.command}`] = (await call(step.command, session, step.input)).ms
    }
    for (const check of scenario.checks) {
      const [kind, arg] = check.split(':') as [string, string | undefined]
      if (kind === 'state') checks.state = normalize(await sessionState(session))
      else if (kind === 'measure') checks.measure = (await call('body.measure', session)).result
      else if (kind === 'params') checks.params = (await call('body.params', session)).result
      else if (kind === 'render') {
        const file = join(outDir, 'renders', `${scenario.name}.${arg}.png`)
        const {result, ms} = await call('render', session, {...spec.cameras[arg!], out: file})
        timings[`render:${arg}`] = ms
        checks[check] = {
          file: `renders/${scenario.name}.${arg}.png`,
          width: result.width,
          height: result.height,
          sha256: sha256(readFileSync(file)),
        }
      } else if (kind === 'glb') {
        const file = join(outDir, 'files', `${scenario.name}.glb`)
        const {ms} = await call('export', session, {format: 'glb', out: file, resolution: 512})
        timings.glb = ms
        checks.glb = summarizeGlb(readFileSync(file))
      } else if (kind === 'project' || kind === 'reopen') {
        const file = join(outDir, 'files', `${scenario.name}.project`)
        if (kind === 'project' || !existsSync(file)) {
          const {ms} = await call('session.save', session, {path: file})
          timings.save = ms
        }
        if (kind === 'project') {
          const entries = unzip(readFileSync(file))
          const project: Record<string, unknown> = {}
          // project.json pins its side files by digest. Those files carry fresh ids and
          // times, so check each digest against the bytes and compare the files normalized.
          const doc = entries.get('project.json')
          const pinned = doc ? JSON.parse(Buffer.from(doc).toString('utf8')) : null
          for (const [member, key] of [
            ['faces.json', 'faceLibraryHash'],
            ['lips.json', 'lipLibraryHash'],
            ['wardrobe.json', 'wardrobeHash'],
          ] as const) {
            const bytes = entries.get(member)
            if (pinned?.[key] !== undefined && bytes && pinned[key] === sha256(bytes))
              pinned[key] = `<sha256 of ${member}>`
          }
          for (const [name, bytes] of [...entries].sort(([a], [b]) => a.localeCompare(b))) {
            const json =
              name === 'project.json'
                ? pinned
                : name.endsWith('.json')
                  ? JSON.parse(Buffer.from(bytes).toString('utf8'))
                  : null
            project[name] = json !== null ? normalize(json) : sha256(bytes)
          }
          checks.project = project
        } else {
          const copy = `${session}-reopen`
          timings.reopen = (await call('session.open', undefined, {name: copy, path: file, replace: true})).ms
          checks.reopen = normalize(await sessionState(copy))
          await call('session.close', undefined, {name: copy, forget: true}).catch(() => {})
        }
      } else throw new Error(`unknown check ${check}`)
    }
    await call('session.close', undefined, {name: session, forget: true}).catch(() => {})
    record[scenario.name] = {checks, timings, totalMs: Date.now() - t0}
  }
  return record
}

function compare(golden: Record<string, any>, current: Record<string, any>, goldenDir: string, runDir: string) {
  const failures: string[] = []
  const lines: string[] = []
  for (const scenario of scenarios) {
    const g = golden[scenario.name]
    const c = current[scenario.name]
    if (!g) {
      failures.push(`${scenario.name}: no golden (capture first)`)
      continue
    }
    for (const check of scenario.checks) {
      const key = check
      let result: string
      if (check.startsWith('render:')) {
        const a = decodePng(readFileSync(join(goldenDir, g.checks[key].file)))
        const b = decodePng(readFileSync(join(runDir, c.checks[key].file)))
        const d = diffPixels(a, b, TOLERANCE.pixelThreshold)
        const ok = d.sameSize && d.over <= TOLERANCE.pixelShare && d.mean <= TOLERANCE.pixelMean
        result = `${ok ? 'ok  ' : 'FAIL'} ${scenario.name} ${check}: ${(d.over * 100).toFixed(4)}% px over ${TOLERANCE.pixelThreshold}/255, mean ${d.mean.toFixed(4)}, max ${d.max}${g.checks[key].sha256 === c.checks[key].sha256 ? ' (identical bytes)' : ''}`
        if (!ok) failures.push(result)
      } else {
        const tolerance = check === 'measure' || check === 'params' ? TOLERANCE.number : 0
        const diff = differences(g.checks[check], c.checks[check], tolerance)
        result = `${diff.length ? 'FAIL' : 'ok  '} ${scenario.name} ${check}${diff.length ? `\n       ${diff.join('\n       ')}` : ''}`
        if (diff.length) failures.push(result)
      }
      lines.push(result)
    }
    const slow = Object.entries(c.timings as Record<string, number>)
      .filter(([k, ms]) => g.timings?.[k] > 20 && ms > g.timings[k] * 1.25)
      .map(([k, ms]) => `${k} ${g.timings[k]}→${ms} ms`)
    if (slow.length) lines.push(`info ${scenario.name} slower than golden by >25%: ${slow.join(', ')}`)
  }
  return {failures, lines}
}

async function main() {
  const release = await acquireGpuLock(`golden ${mode} (${repoRoot})`)
  try {
    if (flag('fresh')) await stopDaemon()
    daemon = await startDaemon()
    const status = (await call('daemon.status', undefined, {gpu: true})).result
    const gpu = status.gpu ?? {}
    if (!gpu.renderer) throw new Error(`GPU probe failed: ${JSON.stringify(gpu)}`)
    const key = `${gpu.renderer}-${gpu.gpuMode}`
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 120)
    const goldenDir = join(goldensRoot, key)
    const stamp = new Date().toISOString().replace(/[:.]/g, '-')
    const runDir = join(home, 'golden-runs', `${stamp}-${mode}`)
    // Record the tree whose CLI and engine ran, which can differ from this harness's tree (--exh).
    const tree = dirname(exh!)
    const commit = spawnSync('git', ['rev-parse', 'HEAD'], {cwd: tree, encoding: 'utf8'}).stdout.trim()
    const dirty =
      spawnSync('git', ['status', '--porcelain', '--untracked-files=no'], {
        cwd: tree,
        encoding: 'utf8',
      }).stdout.trim() !== ''
    console.error(
      `golden: ${mode} on ${gpu.renderer} (${gpu.gpuMode}), tree ${commit}${dirty ? ' + local changes' : ''}`,
    )
    const record = await runScenarios(runDir)
    const meta = {
      commit,
      dirty,
      renderer: gpu.renderer,
      gpuMode: gpu.gpuMode,
      at: new Date().toISOString(),
      exh,
      scenarios: scenarios.map(s => s.name),
    }
    writeFileSync(
      join(runDir, 'manifest.json'),
      JSON.stringify({meta, tolerance: TOLERANCE, scenarios: record}, null, 2),
    )
    if (mode === 'capture') {
      if (only && existsSync(join(goldenDir, 'manifest.json'))) {
        // Merge a partial capture into the existing baseline.
        const previous = JSON.parse(readFileSync(join(goldenDir, 'manifest.json'), 'utf8'))
        Object.assign(previous.scenarios, record)
        previous.meta = {...previous.meta, updated: [...(previous.meta.updated ?? []), meta]}
        cpSync(join(runDir, 'renders'), join(goldenDir, 'renders'), {recursive: true})
        writeFileSync(join(goldenDir, 'manifest.json'), JSON.stringify(previous, null, 2))
      } else {
        if (existsSync(goldenDir)) renameSync(goldenDir, `${goldenDir}.replaced-${stamp}`)
        mkdirSync(goldenDir, {recursive: true})
        cpSync(join(runDir, 'renders'), join(goldenDir, 'renders'), {recursive: true})
        writeFileSync(
          join(goldenDir, 'manifest.json'),
          JSON.stringify({meta, tolerance: TOLERANCE, scenarios: record}, null, 2),
        )
      }
      console.log(`golden: captured ${scenarios.length} scenarios into ${goldenDir}`)
      return 0
    }
    if (!existsSync(join(goldenDir, 'manifest.json'))) {
      console.error(`golden: no goldens for this GPU at ${goldenDir}; run capture first.`)
      return 1
    }
    const golden = JSON.parse(readFileSync(join(goldenDir, 'manifest.json'), 'utf8'))
    const {failures, lines} = compare(golden.scenarios, record, goldenDir, runDir)
    console.log(lines.join('\n'))
    console.log(
      `\ngolden: compared against ${goldenDir} (captured from ${golden.meta.commit}${golden.meta.dirty ? ' + local changes' : ''} at ${golden.meta.at})`,
    )
    console.log(`golden: this run is in ${runDir}`)
    console.log(failures.length ? `golden: FAIL, ${failures.length} check(s) differ` : 'golden: PASS')
    return failures.length ? 1 : 0
  } finally {
    // Leave a daemon that was already running; stop the one this run started unless --keep.
    if (startedHere && !flag('keep')) await stopDaemon()
    release()
  }
}

main().then(
  code => process.exit(code),
  error => {
    console.error(`golden: ${(error as Error).stack || error}`)
    process.exit(1)
  },
)
