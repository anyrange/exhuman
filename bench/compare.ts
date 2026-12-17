// G. The headline comparison: one realistic agent task done with exhuman (CLI on
// a warm daemon, one `exh run` batch, cold, and a persistent HTTP client) and the
// upstream way (a Playwright script in the style of scripts/qa/exports.mjs against
// the repo's backend dev server). Plus a capability table derived from the code.
import {spawn} from 'node:child_process'
import {chmod, mkdir, readFile, rm, writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import {commands} from '../apps/server/src/registry.ts'
import {checkGlbFile, checkPng, now, repo, section, sleep, stats, type Ctx} from './lib.ts'

const TASK = join(repo, 'bench', 'task')

/** Code lines an agent has to write: non-blank, non-comment, minus benchmark instrumentation. */
export async function codeLines(file: string): Promise<number> {
  const text = await readFile(file, 'utf8')
  return text.split('\n').filter(l => {
    const t = l.trim()
    return t && !t.startsWith('//') && !t.startsWith('#') && !t.endsWith('//timing')
  }).length
}

/** Run a task script line by line (each `exh …` line timed on its own), stopping at the first failure. */
async function runLines(script: string, {cwd, env}: {cwd: string; env: NodeJS.ProcessEnv}) {
  const text = (await readFile(script, 'utf8')).replaceAll('"$(dirname "$0")', `"${TASK}`)
  const steps: {line: string; ms: number}[] = []
  let stdout = ''
  for (const line of text.split('\n').filter(l => l.startsWith('exh '))) {
    const t0 = now()
    const r = await new Promise<{code: number; out: string}>(resolve => {
      const child = spawn('/bin/sh', ['-c', line], {cwd, env})
      let out = ''
      child.stdout.on('data', c => {
        out += c
      })
      child.stderr.on('data', c => {
        out += c
      })
      child.on('close', code => resolve({code: code ?? 1, out}))
    })
    steps.push({line, ms: now() - t0})
    stdout += r.out
    if (r.code) return {ms: steps.reduce((a, b) => a + b.ms, 0), code: r.code, stdout, stderr: '', steps}
  }
  return {ms: steps.reduce((a, b) => a + b.ms, 0), code: 0, stdout, stderr: '', steps}
}

function node(
  args: string[],
  {cwd, env}: {cwd: string; env: NodeJS.ProcessEnv},
): Promise<{ms: number; code: number; stdout: string; stderr: string}> {
  return new Promise(resolve => {
    const t0 = now()
    const child = spawn(process.execPath, args, {cwd, env})
    let stdout = '',
      stderr = ''
    child.stdout.on('data', c => {
      stdout += c
    })
    child.stderr.on('data', c => {
      stderr += c
    })
    child.on('close', code => resolve({ms: now() - t0, code: code ?? 1, stdout, stderr}))
  })
}

/** The repo's backend dev server (what scripts/qa use), on its own port, serving the same asset pack. */
async function devServer(ctx: Ctx, port: number) {
  const env = {
    ...process.env,
    HUMANOIT_PACKAGES_ROOT: join(ctx.assets, 'packages'),
    HUMANOIT_EPIC_ROOT: join(ctx.assets, 'epic'),
    HUMANOIT_IMPORT_ROOT: join(ctx.assets, 'epic'),
  }
  const t0 = now()
  const engine = join(repo, 'packages', 'engine')
  const child = spawn(
    process.execPath,
    [join(engine, 'node_modules', 'vite', 'bin', 'vite.js'), '--mode', 'backend', '--port', String(port)],
    {cwd: engine, env, stdio: 'ignore'},
  )
  const deadline = Date.now() + 60000
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`http://127.0.0.1:${port}/editor.html`, {signal: AbortSignal.timeout(1000)})
      if (res.ok) break
    } catch {}
    await sleep(50)
  }
  const ms = now() - t0
  return {
    ms,
    stop: async () => {
      child.kill('SIGTERM')
      await new Promise(r => child.once('exit', r))
      await sleep(300)
    },
  }
}

export async function compareSection(ctx: Ctx) {
  const {d, N, log, art} = ctx
  const out = section('compare', 'G. Headline: one agent task, exhuman vs the upstream approach')
  const dir = join(art, 'task')
  await mkdir(dir, {recursive: true})
  const shim = join(art, 'shim')
  await mkdir(shim, {recursive: true})
  await writeFile(
    join(shim, 'exh'),
    `#!/bin/sh\nexec "${process.execPath}" "${join(repo, 'apps', 'server', 'bin', 'exh.mjs')}" "$@"\n`,
  )
  await chmod(join(shim, 'exh'), 0o755)
  const env = {...d.env(), PATH: `${shim}:${process.env.PATH}`}
  const runs = N.expensive

  const verify = async (png: string, glb: string, size?: {width: number; height: number}) => {
    const image = checkPng(await readFile(png), size)
    const model = await checkGlbFile(glb)
    if (model.skins < 1 || !model.joints.every(j => j > 300))
      throw new Error(`GLB is not rigged: ${JSON.stringify(model)}`)
    await rm(glb, {force: true})
    return {image, model}
  }

  // exhuman: 7 CLI calls on a warm daemon.
  const warm: number[] = [],
    outBytes: number[] = [],
    cliSteps: Record<string, number[]> = {}
  let last: any
  await d.run('session.open', {name: 'task', preset: 'asian', replace: true}) // engine + page cache warm
  for (let i = -1; i < runs; i++) {
    const r = await runLines(join(TASK, 'exh-task.sh'), {cwd: dir, env})
    if (i >= 0) for (const step of r.steps) (cliSteps[step.line] ??= []).push(step.ms)
    if (r.code) throw new Error(`exh-task.sh failed: ${r.stdout.slice(-400)} ${r.stderr.slice(-400)}`)
    last = await verify(join(dir, 'task.png'), join(dir, 'task.glb'), {width: 768, height: 1024})
    if (i >= 0) {
      warm.push(r.ms)
      outBytes.push(r.stdout.length)
    }
  }
  log(`  exhuman CLI warm: p50 ${stats(warm).p50} ms`)

  // exhuman: session.open + one `exh run` batch.
  const batch: number[] = [],
    batchBytes: number[] = []
  for (let i = -1; i < runs; i++) {
    const r = await runLines(join(TASK, 'exh-batch.sh'), {cwd: dir, env})
    if (r.code) throw new Error(`exh-batch.sh failed: ${r.stdout.slice(-400)}`)
    await verify(join(dir, 'batch.png'), join(dir, 'batch.glb'), {width: 768, height: 1024})
    if (i >= 0) {
      batch.push(r.ms)
      batchBytes.push(r.stdout.length)
    }
  }
  log(`  exhuman batch warm: p50 ${stats(batch).p50} ms`)

  // exhuman: a persistent HTTP client (what an MCP server or a script holding a connection does).
  const http: number[] = []
  for (let i = -1; i < runs; i++) {
    const t0 = now()
    await d.run('session.open', {name: 'task', preset: 'asian', replace: true})
    await d.run('body.set', {values: {height: 170, waist: 64}}, 'task')
    await d.run('hair.set', {style: 'Hair_S_Casual', color: '#3b2a20'}, 'task')
    await d.run('clothing.add', {garment: 'hoodie'}, 'task')
    await d.run('clothing.dye', {garment: 'hoodie', color: '#7a2e2e'}, 'task')
    await d.run('render', {view: 'front', width: 768, height: 1024, out: join(dir, 'http.png')}, 'task')
    await d.run('export', {format: 'glb', out: join(dir, 'http.glb')}, 'task')
    const ms = now() - t0
    await verify(join(dir, 'http.png'), join(dir, 'http.glb'), {width: 768, height: 1024})
    if (i >= 0) http.push(ms)
  }

  // Iteration: one more measurement change, then look at the result (an agent's inner loop).
  const lookCli: number[] = [],
    lookHttp: number[] = []
  for (let i = -N.warmup; i < N.cheap; i++) {
    const png = join(dir, 'look.png')
    const t0 = now()
    await d.cliOk(['-s', 'task', 'body.set', `waist=${i & 1 ? 62 : 66}`])
    await d.cliOk(['-s', 'task', 'render', 'front', '--width', '768', '--height', '1024', '--out', png])
    const ms = now() - t0
    checkPng(await readFile(png), {width: 768, height: 1024})
    const t1 = now()
    await d.run('body.set', {values: {waist: i & 1 ? 66 : 62}}, 'task')
    await d.run('render', {view: 'front', width: 768, height: 1024, out: png}, 'task')
    const msHttp = now() - t1
    checkPng(await readFile(png), {width: 768, height: 1024})
    if (i >= 0) {
      lookCli.push(ms)
      lookHttp.push(msHttp)
    }
  }

  // exhuman: cold — no daemon running, then the same 7 CLI calls.
  const cold: number[] = []
  for (let i = 0; i < runs; i++) {
    await d.stop()
    const r = await runLines(join(TASK, 'exh-task.sh'), {cwd: dir, env})
    if (r.code) throw new Error(`cold exh-task.sh failed: ${r.stdout.slice(-400)}`)
    await verify(join(dir, 'task.png'), join(dir, 'task.glb'), {width: 768, height: 1024})
    cold.push(r.ms)
  }
  log(`  exhuman CLI cold: p50 ${stats(cold).p50} ms`)
  await d.connect()

  // Upstream style: Playwright script against the backend dev server.
  const port = 5849
  const chromeArgs = '--use-angle=metal --enable-gpu --ignore-gpu-blocklist'
  const upEnv = (args: string) => ({...process.env, PORT: String(port), OUT: dir, CHROME_ARGS: args})
  const upstream = async (args: string) => {
    const r = await node([join(TASK, 'upstream-task.mjs')], {cwd: repo, env: upEnv(args)})
    if (r.code) throw new Error(`upstream-task.mjs failed: ${r.stderr.slice(-800)}`)
    const report = JSON.parse(r.stdout.trim().split('\n').at(-1)!)
    const checked = await verify(join(dir, 'upstream.png'), join(dir, 'upstream.glb'))
    return {ms: r.ms, report, checked}
  }
  let server = await devServer(ctx, port)
  const serverFirst = server.ms
  const upWarm: number[] = [],
    upLook: number[] = [],
    upSteps: Record<string, number[]> = {}
  let upCheck: any
  try {
    await upstream(chromeArgs) // warm the dev server's module graph and the optimizer cache
    for (let i = 0; i < runs; i++) {
      const r = await upstream(chromeArgs)
      upWarm.push(r.ms)
      upCheck = r.checked
      let prev = 0
      for (const [k, v] of Object.entries(r.report.steps as Record<string, number>)) {
        ;(upSteps[k] ??= []).push(v - prev)
        prev = v
      }
    }
    log(`  upstream warm dev server: p50 ${stats(upWarm).p50} ms`)
    // The upstream script keeps no live session: looking at one more change means running it again (without the export).
    for (let i = 0; i < runs; i++) {
      const r = await node([join(TASK, 'upstream-task.mjs')], {cwd: repo, env: {...upEnv(chromeArgs), LOOK_ONLY: '1'}})
      if (r.code) throw new Error(`upstream-task.mjs (LOOK_ONLY) failed: ${r.stderr.slice(-800)}`)
      checkPng(await readFile(join(dir, 'upstream.png')))
      upLook.push(r.ms)
    }
  } finally {
    await server.stop()
  }
  // Upstream cold: start the backend dev server, then the script.
  const upCold: number[] = [],
    upServer: number[] = []
  for (let i = 0; i < Math.min(runs, 5); i++) {
    const t0 = now()
    server = await devServer(ctx, port)
    try {
      await upstream(chromeArgs)
      upCold.push(now() - t0)
      upServer.push(server.ms)
    } finally {
      await server.stop()
    }
  }
  // scripts/qa launch Chrome with no GPU flags; time the script that way too.
  server = await devServer(ctx, port)
  let defaultFlags: number | string
  try {
    await upstream('')
    defaultFlags = Math.round((await upstream('')).ms)
  } catch (error) {
    defaultFlags = `failed: ${(error as Error).message.slice(0, 120)}`
  } finally {
    await server.stop()
  }

  const lines = {
    cli: await codeLines(join(TASK, 'exh-task.sh')),
    batch: (await codeLines(join(TASK, 'exh-batch.sh'))) + (await codeLines(join(TASK, 'task.json'))),
    upstream: await codeLines(join(TASK, 'upstream-task.mjs')),
  }
  const s = (v: number[]) => stats(v)
  out.rows.push(
    {
      id: 'task.cli.warm',
      label: 'exhuman: 7 `exh` CLI calls, warm daemon',
      includes:
        'the 7 `exh` lines of exhuman/bench/task/exh-task.sh, each run as its own shell command (a fresh CLI process each), summed: open, body, hair, garment, dye, render 768×1024, export glb',
      client: s(warm),
      values: {stdoutBytes: Math.round(outBytes.reduce((a, b) => a + b, 0) / outBytes.length)},
    },
    {
      id: 'task.batch.warm',
      label: 'exhuman: session.open + one `exh run` batch, warm daemon',
      includes: 'the 2 `exh` lines of exh-batch.sh + task.json (render and export inside the batch), summed',
      client: s(batch),
      values: {stdoutBytes: Math.round(batchBytes.reduce((a, b) => a + b, 0) / batchBytes.length)},
    },
    {
      id: 'task.http.warm',
      label: 'exhuman: same 7 commands over one kept-alive HTTP connection',
      includes: 'what `exh mcp` or any persistent client pays; no process starts',
      client: s(http),
    },
    {
      id: 'task.cli.cold',
      label: 'exhuman: 7 `exh` CLI calls, cold (no daemon)',
      includes: 'first call spawns the daemon, Vite and Chrome',
      client: s(cold),
    },
    {
      id: 'task.upstream.warm',
      label: 'upstream style: Playwright script, dev server already running',
      includes:
        'node upstream-task.mjs end to end: launch Chrome (Metal flags), load editor ?qa=1, forma edits, canvas screenshot, UI export download',
      client: s(upWarm),
    },
    {
      id: 'task.upstream.cold',
      label: 'upstream style: start the dev server + the script',
      includes: 'vite --mode backend start until /editor.html answers, then the script',
      client: s(upCold),
      values: {devServerStartP50: s(upServer).p50, firstDevServerStart: Math.round(serverFirst)},
    },
  )
  out.tables.push({
    title:
      'Headline task: open the default character, set height and waist, hairstyle + colour, add a garment and dye it, render a front image, export a GLB',
    columns: ['approach', 'p50 s', 'min s', 'max s', 'N', 'code an agent writes'],
    rows: [
      ['exhuman CLI, warm daemon (7 calls)', ...sec(s(warm)), `${lines.cli} shell lines`],
      ['exhuman `exh run` batch, warm daemon', ...sec(s(batch)), `${lines.batch} lines (2 commands + JSON)`],
      ['exhuman over one HTTP/MCP connection, warm', ...sec(s(http)), '7 tool calls'],
      ['exhuman CLI, cold (no daemon)', ...sec(s(cold)), `${lines.cli} shell lines`],
      ['upstream Playwright script, dev server running', ...sec(s(upWarm)), `${lines.upstream} lines of JS`],
      [
        'upstream Playwright script + dev server start',
        ...sec(s(upCold)),
        `${lines.upstream} lines of JS + a server to run`,
      ],
    ],
    note: `Both produce a front image and a rigged GLB from the same asset pack and the same editor code; every output was checked (PNG non-blank, GLB parsed: ${last.model.meshes} meshes, ${last.model.skins} skins, ${last.model.joints[0]} joints). The upstream screenshot is the editor canvas (${upCheck?.image.width}×${upCheck?.image.height}, with the ruler and view gizmo), exhuman's render is a clean 768×1024 photo. Upstream with QA-default Chrome flags (no GPU flags): ${typeof defaultFlags === 'number' ? `${(defaultFlags / 1000).toFixed(1)} s` : defaultFlags}.`,
  })
  out.rows.push(
    {
      id: 'look.cli',
      label: 'exhuman: one more body.set + render 768×1024 via 2 CLI calls',
      includes: 'two fresh `exh` processes on the live session; PNG checked',
      client: s(lookCli),
    },
    {
      id: 'look.http',
      label: 'exhuman: one more body.set + render 768×1024 over HTTP',
      includes: 'two calls on a kept-alive connection; PNG checked',
      client: s(lookHttp),
    },
    {
      id: 'look.upstream',
      label: 'upstream style: re-run the script to look at one more change',
      includes:
        'upstream-task.mjs with LOOK_ONLY=1 (launch, load, all edits, screenshot; no export), dev server running; PNG checked',
      client: s(upLook),
    },
  )
  out.tables.push({
    title: "Iteration: change one measurement and look at the result again (an agent's inner loop)",
    columns: ['approach', 'p50 ms', 'p95 ms', 'N'],
    rows: [
      ['exhuman, 2 CLI calls on the live session', s(lookCli).p50, s(lookCli).p95, s(lookCli).n],
      ['exhuman, 2 HTTP/MCP calls on the live session', s(lookHttp).p50, s(lookHttp).p95, s(lookHttp).n],
      ['upstream style: run the script again (no live session)', s(upLook).p50, s(upLook).p95, s(upLook).n],
    ],
  })
  out.tables.push({
    title: 'exhuman CLI, where the time goes (p50 ms per call, warm daemon)',
    columns: ['call', 'p50 ms'],
    rows: Object.entries(cliSteps).map(([line, v]) => [
      '`' + line.replace(/^exh --session task /, '') + '`',
      stats(v).p50,
    ]),
  })
  out.tables.push({
    title: 'Upstream script, where the time goes (p50 ms per step, dev server running)',
    columns: ['step', 'p50 ms'],
    rows: Object.entries(upSteps).map(([k, v]) => [
      (
        {
          chrome: 'launch Chrome',
          ready: 'load editor → ready',
          edits: 'body + hair + garment edits',
          screenshot: 'front view + canvas screenshot',
          export: 'Export dialog → terms → GLB download',
        } as Record<string, string>
      )[k] ?? k,
      stats(v).p50,
    ]),
  })
  out.tables.push(await capabilities())
  return out
}

const sec = (s: {p50: number; min: number; max: number; n: number}) => [
  (s.p50 / 1000).toFixed(1),
  (s.min / 1000).toFixed(1),
  (s.max / 1000).toFixed(1),
  s.n,
]

/** What an agent can do through each MCP server, derived from the code. */
async function capabilities() {
  // Upstream: tools registered directly in mcp/server.mjs plus one per entry of the bridge protocol
  // (src/automation/protocol.js). Both were removed in P0; this list was read from them at b61833f.
  const upstreamTools = [
    'humanoit_pair',
    'humanoit_inspect',
    'humanoit_open_panel',
    'humanoit_set_hair_color',
    'humanoit_set_garment_color',
  ]
  const groups = new Map<string, number>()
  for (const c of commands) groups.set(c.group, (groups.get(c.group) ?? 0) + 1)
  const direct = commands.filter(c => c.mcp).length + 2
  const has = (group: string) => `${groups.get(group) ?? 0} commands`
  return {
    title: 'Capability: upstream MCP (`mcp/server.mjs`) vs exhuman MCP (`exh mcp`)',
    columns: ['area', 'upstream MCP', 'exhuman'],
    rows: [
      [
        'tools',
        `${upstreamTools.length}: ${upstreamTools.join(', ')}`,
        `${direct} direct tools + \`invoke\` for all ${commands.length} commands`,
      ],
      [
        'needs',
        'an open editor tab, the user enables the assistant and pastes a one-time pairing code; Companion running',
        'nothing: headless; the daemon starts on first call',
      ],
      [
        'session / history',
        'no (undo only through the editor UI)',
        `${has('session')} session, ${has('history')} history, ${has('snapshot')} snapshot, ${has('batch')} batch`,
      ],
      ['body', 'no', has('body')],
      ['face, skin, eyes, makeup', 'no', has('face')],
      ['hair', 'colour of the applied hairstyle only', has('hair')],
      ['clothing', 'dye a worn garment (whole) only', has('clothing')],
      ['pose / animation', 'no', has('pose')],
      ['scene / lighting', 'no', has('scene')],
      ['state + catalog', 'inspect: panel, hair colour, garment ids/colours', has('state')],
      ['render images', 'no (never returns images)', 'render, render.sheet (PNG inline over MCP) + frame route'],
      [
        'export files',
        'no (protocol accepts no files)',
        'export: glb, obj, animation, csv, maps, faceMaps, assembly, project; session.save',
      ],
    ],
    note: 'Upstream tool list from mcp/server.mjs + src/automation/protocol.js as of b61833f (removed since); exhuman counts from the command registry (exhuman/src/registry.ts) at run time.',
  }
}
