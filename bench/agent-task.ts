// G. One realistic agent task: single CLI calls on a warm and a cold daemon, one `exh run` batch and a
// persistent HTTP client.
import {spawn} from 'node:child_process'
import {chmod, mkdir, readFile, rm, writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import {checkGlbFile, checkPng, now, repo, section, stats, type Ctx} from './lib.ts'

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

export async function taskSection(ctx: Ctx) {
  const {d, N, log, art} = ctx
  const out = section('task', 'G. One agent task')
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

  // 7 CLI calls on a warm daemon.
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

  // session.open + one `exh run` batch.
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

  // a persistent HTTP client (what an MCP server or a script holding a connection does).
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
  // Both ways edit the same session in turn, so each sets a value the other did not leave behind:
  // setting the value the body already has would time an edit that changes nothing.
  const lookCli: number[] = [],
    lookHttp: number[] = []
  for (let i = -N.warmup; i < N.cheap; i++) {
    const png = join(dir, 'look.png')
    const t0 = now()
    await d.cliOk(['-s', 'task', 'body.set', 'waist=62'])
    await d.cliOk(['-s', 'task', 'render', 'front', '--width', '768', '--height', '1024', '--out', png])
    const ms = now() - t0
    checkPng(await readFile(png), {width: 768, height: 1024})
    const t1 = now()
    await d.run('body.set', {values: {waist: 66}}, 'task')
    await d.run('render', {view: 'front', width: 768, height: 1024, out: png}, 'task')
    const msHttp = now() - t1
    checkPng(await readFile(png), {width: 768, height: 1024})
    if (i >= 0) {
      lookCli.push(ms)
      lookHttp.push(msHttp)
    }
  }

  // cold — no daemon running, then the same 7 CLI calls.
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

  const lines = {
    cli: await codeLines(join(TASK, 'exh-task.sh')),
    batch: (await codeLines(join(TASK, 'exh-batch.sh'))) + (await codeLines(join(TASK, 'task.json'))),
  }
  const s = (v: number[]) => stats(v)
  out.rows.push(
    {
      id: 'task.cli.warm',
      label: '7 `exh` CLI calls, warm daemon',
      includes:
        'the 7 `exh` lines of bench/task/exh-task.sh, each run as its own shell command (a fresh CLI process each), summed: open, body, hair, garment, dye, render 768×1024, export glb',
      client: s(warm),
      values: {stdoutBytes: Math.round(outBytes.reduce((a, b) => a + b, 0) / outBytes.length)},
    },
    {
      id: 'task.batch.warm',
      label: 'session.open + one `exh run` batch, warm daemon',
      includes: 'the 2 `exh` lines of exh-batch.sh + task.json (render and export inside the batch), summed',
      client: s(batch),
      values: {stdoutBytes: Math.round(batchBytes.reduce((a, b) => a + b, 0) / batchBytes.length)},
    },
    {
      id: 'task.http.warm',
      label: 'same 7 commands over one kept-alive HTTP connection',
      includes: 'what `exh mcp` or any persistent client pays; no process starts',
      client: s(http),
    },
    {
      id: 'task.cli.cold',
      label: '7 `exh` CLI calls, cold (no daemon)',
      includes: 'first call starts the daemon and Chrome',
      client: s(cold),
    },
  )
  out.tables.push({
    title:
      'The task: open the default character, set height and waist, hairstyle + colour, add a garment and dye it, render a front image, export a GLB',
    columns: ['approach', 'p50 s', 'min s', 'max s', 'N', 'code an agent writes'],
    rows: [
      ['CLI, warm daemon (7 calls)', ...sec(s(warm)), `${lines.cli} shell lines`],
      ['`exh run` batch, warm daemon', ...sec(s(batch)), `${lines.batch} lines (2 commands + JSON)`],
      ['Over one HTTP/MCP connection, warm', ...sec(s(http)), '7 tool calls'],
      ['CLI, cold (no daemon)', ...sec(s(cold)), `${lines.cli} shell lines`],
    ],
    note: `Every output was checked (PNG non-blank, GLB parsed: ${last.model.meshes} meshes, ${last.model.skins} skins, ${last.model.joints[0]} joints).`,
  })
  out.rows.push(
    {
      id: 'look.cli',
      label: 'one more body.set + render 768×1024 via 2 CLI calls',
      includes: 'two fresh `exh` processes on the live session; PNG checked',
      client: s(lookCli),
    },
    {
      id: 'look.http',
      label: 'one more body.set + render 768×1024 over HTTP',
      includes: 'two calls on a kept-alive connection; PNG checked',
      client: s(lookHttp),
    },
  )
  out.tables.push({
    title: "Iteration: change one measurement and look at the result again (an agent's inner loop)",
    columns: ['approach', 'p50 ms', 'p95 ms', 'N'],
    rows: [
      ['2 CLI calls on the live session', s(lookCli).p50, s(lookCli).p95, s(lookCli).n],
      ['2 HTTP/MCP calls on the live session', s(lookHttp).p50, s(lookHttp).p95, s(lookHttp).n],
    ],
  })
  out.tables.push({
    title: 'CLI, where the time goes (p50 ms per call, warm daemon)',
    columns: ['call', 'p50 ms'],
    rows: Object.entries(cliSteps).map(([line, v]) => [
      '`' + line.replace(/^exh --session task /, '') + '`',
      stats(v).p50,
    ]),
  })
  return out
}

const sec = (s: {p50: number; min: number; max: number; n: number}) => [
  (s.p50 / 1000).toFixed(1),
  (s.min / 1000).toFixed(1),
  (s.max / 1000).toFixed(1),
  s.n,
]
