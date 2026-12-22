// The golden gate: drive a fixed list of exh scenarios through a real daemon and
// compare state, body numbers, renders, GLB exports and project bundles with a
// stored baseline. It talks to the daemon only over its HTTP API, so the same
// harness checks any tree that ships an `exh` CLI.
//
//   node scripts/golden/golden.ts capture [--only a,b] [--exh path] [--settle ms] [--force]
//   node scripts/golden/golden.ts check   [--only a,b] [--exh path] [--settle ms] [--against gpu-key]
//
// Every run starts its own daemon in a new temporary EXH_HOME on free ports and stops it
// at the end, so it always tests the code in the tree, never a daemon that was already
// running an older version of it. The character assets come from EXH_ASSETS_DIR.
//
// On the GPU that captured them, goldens must match exactly: the same renderer draws the
// same bytes. `--against` compares with another GPU's goldens, where small pixel
// differences are expected, using the tolerances below.
//
// `--settle` is for `--exh` trees from before headless renders were deterministic: there a
// render races the hair bake, so wait this long before each one. This tree must pass
// without it.
//
// Goldens hold renders and geometry derived from the licensed character, so they
// live outside the checkout: $EXH_GOLDENS_DIR or ~/.exhuman/goldens/<gpu-key>/.
// Outputs of each run go to the system's temporary folder.
import {spawnSync} from 'node:child_process'
import {
  copyFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import {createServer} from 'node:net'
import {homedir, tmpdir} from 'node:os'
import {dirname, join, resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {parseArgs} from 'node:util'
import {acquireGpuLock} from '../lib/gpu-lock.ts'
import {compareScenario} from './compare.ts'
import {encodeNumbers, sha256, summarizeGlb, unzip} from './formats.ts'

const here = dirname(fileURLToPath(import.meta.url))
const repoRoot = resolve(here, '../..')
/** Bumped when what a golden records changes; a check refuses goldens of another version. */
const FORMAT = 2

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

const USAGE = `usage: golden.ts capture [--only a,b] [--exh path/to/exh.mjs] [--settle ms] [--force]
       golden.ts check   [--only a,b] [--exh path/to/exh.mjs] [--settle ms] [--against gpu-key]`

function usage(message: string): never {
  console.error(`golden: ${message}\n${USAGE}`)
  process.exit(2)
}

// Strict: a mistyped option or scenario name must not quietly check less.
const {mode, options} = (() => {
  try {
    const {positionals, values} = parseArgs({
      allowPositionals: true,
      options: {
        only: {type: 'string'},
        exh: {type: 'string'},
        settle: {type: 'string', default: '0'},
        force: {type: 'boolean', default: false},
        against: {type: 'string'},
      },
    })
    if (positionals.length !== 1) throw new Error('expected one mode')
    return {mode: positionals[0]!, options: values}
  } catch (error) {
    return usage((error as Error).message)
  }
})()
if (mode !== 'capture' && mode !== 'check') usage(`unknown mode "${mode}"`)

const exh = options.exh ? resolve(options.exh) : join(repoRoot, 'apps/server/bin/exh.mjs')
const settle = Number(options.settle)
if (!(settle >= 0)) usage(`--settle needs milliseconds, not "${options.settle}"`)
if (!existsSync(exh)) usage(`no exh CLI at ${exh}`)
const userHome = join(homedir(), '.exhuman')
const assets = resolve(
  process.env.EXH_ASSETS_DIR || join(process.env.EXH_HOME ? resolve(process.env.EXH_HOME) : userHome, 'assets'),
)
if (!existsSync(join(assets, 'packages')))
  usage(`no character assets at ${assets}; run \`exh setup\` or set EXH_ASSETS_DIR`)
const goldensRoot = resolve(process.env.EXH_GOLDENS_DIR || join(userHome, 'goldens'))
const spec = JSON.parse(readFileSync(join(here, 'scenarios.json'), 'utf8')) as Spec
const only = options.only?.split(',').map(name => name.trim())
const unknown = only?.filter(name => !spec.scenarios.some(s => s.name === name)) ?? []
if (unknown.length)
  usage(
    `unknown scenario ${unknown.map(n => `"${n}"`).join(', ')}; known: ${spec.scenarios.map(s => s.name).join(', ')}`,
  )
const scenarios = spec.scenarios.filter(s => !only || only.includes(s.name))

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms))

const freePort = () =>
  new Promise<number>((done, fail) => {
    const server = createServer()
    server.once('error', fail)
    server.listen(0, '127.0.0.1', () => {
      const {port} = server.address() as {port: number}
      server.close(() => done(port))
    })
  })

const pidAlive = (pid: number) => {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

/** Start a daemon from `exh` in a new home. Nothing it needs comes from a home that exists already. */
async function startDaemon() {
  const home = mkdtempSync(join(tmpdir(), 'exh-golden-home-'))
  // A tree from before EXH_ASSETS_DIR reads <home>/assets; the link serves both.
  symlinkSync(assets, join(home, 'assets'))
  const env: NodeJS.ProcessEnv = {...process.env, EXH_HOME: home, EXH_ASSETS_DIR: assets}
  // Settings of the caller's own daemon and sessions must not reach this one. The ports are
  // passed explicitly because an older tree would take the shared 5880/5890 instead.
  for (const name of ['EXH_SESSION', 'EXH_PACKAGES_ROOT', 'EXH_EPIC_ROOT', 'EXH_IMPORT_ROOT']) delete env[name]
  env.EXH_PORT = String(await freePort())
  env.EXH_ENGINE_PORT = String(await freePort())
  const log = join(home, 'daemon.log')
  const read = () => JSON.parse(readFileSync(join(home, 'daemon.json'), 'utf8')) as DaemonFile
  let info: DaemonFile | undefined
  const stop = async () => {
    try {
      info ??= read()
      const {pid, url, token} = info
      await fetch(`${url}/v1/shutdown`, {method: 'POST', headers: {authorization: `Bearer ${token}`}}).catch(() => {})
      for (let i = 0; i < 150 && pidAlive(pid); i++) await sleep(200)
      if (pidAlive(pid)) process.kill(pid)
    } catch {
      // It never started.
    }
    rmSync(home, {recursive: true, force: true})
  }
  const result = spawnSync(process.execPath, [exh, 'daemon.status'], {env, encoding: 'utf8'})
  if (result.status !== 0) {
    const tail = existsSync(log) ? readFileSync(log, 'utf8').slice(-2000) : ''
    await stop()
    throw new Error(`exh daemon.status failed: ${result.stderr || result.stdout}\n${tail}`)
  }
  info = read()
  return {info, log, stop}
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
      if (settle && (kind === 'render' || kind === 'glb')) await sleep(settle)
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
        checks.glb = normalize(summarizeGlb(readFileSync(file)))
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

const git = (tree: string, ...args: string[]) => {
  const result = spawnSync('git', args, {cwd: tree, encoding: 'utf8'})
  if (result.status !== 0) throw new Error(`git ${args[0]} failed in ${tree}: ${result.stderr}`)
  return result.stdout.trim()
}

function capture(goldenDir: string, runDir: string, record: Record<string, any>, meta: Record<string, unknown>) {
  const manifest = join(goldenDir, 'manifest.json')
  const previous = existsSync(manifest) ? JSON.parse(readFileSync(manifest, 'utf8')) : undefined
  const line = `${meta.commit}${meta.dirty ? ' + local changes' : ''} ${meta.at} ${scenarios.map(s => s.name).join(',')}\n`
  if (only && previous) {
    if (previous.format !== FORMAT) throw new Error(`${goldenDir} has an old format; capture all scenarios.`)
    // Merge a partial capture into the existing baseline.
    Object.assign(previous.scenarios, record)
    previous.meta = {...previous.meta, updated: [...(previous.meta.updated ?? []), meta]}
    cpSync(join(runDir, 'renders'), join(goldenDir, 'renders'), {recursive: true})
    writeFileSync(manifest, JSON.stringify(previous, null, 2))
    writeFileSync(join(goldenDir, 'COMMIT'), line, {flag: 'a'})
  } else {
    if (existsSync(goldenDir)) renameSync(goldenDir, `${goldenDir}.replaced-${String(meta.at).replace(/[:.]/g, '-')}`)
    mkdirSync(goldenDir, {recursive: true})
    cpSync(join(runDir, 'renders'), join(goldenDir, 'renders'), {recursive: true})
    writeFileSync(manifest, JSON.stringify({format: FORMAT, meta, scenarios: record}, null, 2))
    writeFileSync(join(goldenDir, 'COMMIT'), line)
  }
  console.log(`golden: captured ${scenarios.length} scenarios from ${meta.commit} into ${goldenDir}`)
}

async function main() {
  // Record the tree whose CLI and engine run, which can differ from this harness's tree (--exh).
  const tree = dirname(exh)
  const commit = git(tree, 'rev-parse', 'HEAD')
  const dirty = git(tree, 'status', '--porcelain') !== ''
  if (mode === 'capture' && dirty && !options.force)
    usage(
      `${git(tree, 'rev-parse', '--show-toplevel')} has local changes, so a capture would not belong to a commit; commit them or pass --force`,
    )

  const release = await acquireGpuLock(`golden ${mode} (${repoRoot})`)
  const runDir = mkdtempSync(join(tmpdir(), `exh-golden-${mode}-`))
  let server: Awaited<ReturnType<typeof startDaemon>> | undefined
  const interrupted = () => void server?.stop().finally(() => process.exit(130))
  process.once('SIGINT', interrupted)
  process.once('SIGTERM', interrupted)
  try {
    server = await startDaemon()
    daemon = server.info
    const status = (await call('daemon.status', undefined, {gpu: true})).result
    const gpu = status.gpu ?? {}
    if (!gpu.renderer) throw new Error(`GPU probe failed: ${JSON.stringify(gpu)}`)
    const key = `${gpu.renderer}-${gpu.gpuMode}`
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 120)
    console.error(
      `golden: ${mode} on ${gpu.renderer} (${gpu.gpuMode}), tree ${commit}${dirty ? ' + local changes' : ''}, daemon pid ${daemon.pid}`,
    )
    // Stored and fresh results must have the same shape, so both go through JSON.
    const record = JSON.parse(JSON.stringify(encodeNumbers(await runScenarios(runDir)))) as Record<string, any>
    const meta = {
      commit,
      dirty,
      renderer: gpu.renderer,
      gpuMode: gpu.gpuMode,
      at: new Date().toISOString(),
      exh,
      settle,
    }
    writeFileSync(join(runDir, 'manifest.json'), JSON.stringify({format: FORMAT, meta, scenarios: record}, null, 2))
    if (mode === 'capture') {
      capture(join(goldensRoot, key), runDir, record, meta)
      return 0
    }
    const goldenDir = join(goldensRoot, options.against ?? key)
    if (!existsSync(join(goldenDir, 'manifest.json'))) {
      console.error(`golden: no goldens at ${goldenDir}; run capture first.`)
      return 1
    }
    const golden = JSON.parse(readFileSync(join(goldenDir, 'manifest.json'), 'utf8'))
    if (golden.format !== FORMAT) {
      console.error(
        `golden: ${goldenDir} has format ${golden.format ?? 1}, this harness needs ${FORMAT}; capture again.`,
      )
      return 1
    }
    const exact = goldenDir === join(goldensRoot, key)
    const results = scenarios.flatMap(({name, checks}) =>
      compareScenario({name, checks, golden: golden.scenarios[name], current: record[name], goldenDir, runDir, exact}),
    )
    const failures = results.filter(r => !r.ok)
    if (!results.length) throw new Error('nothing was compared')
    console.log(results.map(r => `${r.ok ? 'ok  ' : 'FAIL'} ${r.text}`).join('\n'))
    for (const {name} of scenarios) {
      const slow = Object.entries(record[name].timings as Record<string, number>)
        .filter(([k, ms]) => golden.scenarios[name]?.timings?.[k] > 20 && ms > golden.scenarios[name].timings[k] * 1.25)
        .map(([k, ms]) => `${k} ${golden.scenarios[name].timings[k]}→${ms} ms`)
      if (slow.length) console.log(`info ${name} slower than golden by >25%: ${slow.join(', ')}`)
    }
    console.log(
      `\ngolden: compared ${results.length} checks ${exact ? 'exactly' : 'with cross-GPU tolerance'} against ${goldenDir}, captured from:\n  ${readFileSync(join(goldenDir, 'COMMIT'), 'utf8').trim().split('\n').join('\n  ')}`,
    )
    console.log(`golden: this run is in ${runDir}`)
    console.log(failures.length ? `golden: FAIL, ${failures.length} check(s) differ` : 'golden: PASS')
    return failures.length ? 1 : 0
  } finally {
    if (server && existsSync(server.log)) copyFileSync(server.log, join(runDir, 'daemon.log'))
    await server?.stop()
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
