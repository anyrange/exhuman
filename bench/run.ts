// exhuman benchmark suite. `vp run bench [options]`
//
//   --quick              smaller N (for checking the suite; results are not for publication)
//   --only a,b           run only these sections: lifecycle, commands, output, transport, scale, gpu, compare
//   --skip a,b           skip sections
//   --out DIR            run artifacts (renders, GLBs, logs, results.json); default $TMPDIR/exhuman-bench
//   --merge FILE         start from an earlier results.json and replace only the sections run now
//   --baseline FILE      add a before/after table against an earlier results.json
//   --report FILE        also write RESULTS.md here (full runs default to bench/RESULTS.md)
//   --keep               leave the bench daemon running afterwards
//
// Needs the installed character assets (`exh setup`) and Chrome; skips cleanly otherwise.
// Runs its own daemon (EXH_HOME under --out, free ports) so the default daemon and
// sessions are untouched. Never writes character output into the repository.
import {mkdir, readFile, writeFile} from 'node:fs/promises'
import {loadavg, tmpdir} from 'node:os'
import {dirname, join, resolve} from 'node:path'
import {acquireGpuLock} from '../scripts/lib/gpu-lock.ts'
import {assetsReady, Daemon, defaultAssets, machine, now, repo, writeJson, type Ctx, type SectionResult} from './lib.ts'
import {renderReport, type Results} from './report.ts'
import {lifecycleSection} from './lifecycle.ts'
import {commandsSection} from './commands.ts'
import {outputSection} from './output.ts'
import {transportSection} from './transport.ts'
import {scaleSection} from './scale.ts'
import {gpuSection} from './gpu.ts'
import {compareSection} from './compare.ts'

const SECTIONS: [string, string, (ctx: Ctx) => Promise<SectionResult>][] = [
  ['lifecycle', 'A. Lifecycle', lifecycleSection],
  ['commands', 'B. Per-command latency (warm session)', commandsSection],
  ['output', 'C. Output: renders, frames, exports', outputSection],
  ['transport', 'D. Transport overhead (same cheap command)', transportSection],
  ['scale', 'E. Concurrency and scale', scaleSection],
  ['compare', 'G. Headline: one agent task, exhuman vs the upstream approach', compareSection],
  ['gpu', 'F. GPU (Metal) vs software (SwiftShader)', gpuSection],
]
const ORDER = ['lifecycle', 'commands', 'output', 'transport', 'scale', 'gpu', 'compare']

function option(args: string[], name: string): string | undefined {
  const i = args.indexOf(name)
  return i >= 0 ? args[i + 1] : undefined
}

async function main() {
  const args = process.argv.slice(2)
  const quick = args.includes('--quick')
  const list = (name: string) =>
    (option(args, name) ?? '')
      .split(',')
      .map(s => s.trim())
      .filter(Boolean)
  const only = list('--only'),
    skip = list('--skip')
  for (const id of [...only, ...skip])
    if (!SECTIONS.some(([s]) => s === id)) throw new Error(`Unknown section "${id}". Sections: ${ORDER.join(', ')}`)
  const selected = SECTIONS.filter(([id]) => (!only.length || only.includes(id)) && !skip.includes(id))
  const outDir = resolve(option(args, '--out') ?? process.env.EXH_BENCH_OUT ?? join(tmpdir(), 'exhuman-bench'))
  await mkdir(outDir, {recursive: true})
  const log = (line: string) => process.stderr.write(line + '\n')

  const assets = process.env.EXH_BENCH_ASSETS ?? defaultAssets()
  const missing = await assetsReady(assets)
  if (missing) {
    log(`exhuman bench: skipped — ${missing}`)
    return
  }
  try {
    const {launchChrome} = await import('../apps/server/src/daemon/engine.ts')
    const {browser} = await launchChrome()
    await browser.close()
  } catch (error) {
    log(`exhuman bench: skipped — Chrome is not available: ${(error as Error).message.split('\n')[0]}`)
    return
  }

  // Timings mean nothing while a golden run or a test suite uses the same GPU.
  const release = await acquireGpuLock('bench')
  const d = new Daemon(join(outDir, 'home'), {
    assets,
    port: process.env.EXH_BENCH_PORT,
    vitePort: process.env.EXH_BENCH_VITE_PORT,
  })
  const N = quick ? {cheap: 8, expensive: 3, warmup: 2} : {cheap: 25, expensive: 6, warmup: 3}
  const ctx: Ctx = {d, quick, art: outDir, assets, N, log}

  const merge = option(args, '--merge')
  const previous: Results | null = merge ? JSON.parse(await readFile(merge, 'utf8')) : null
  const results: Results = {
    version: 1,
    date: new Date().toISOString(),
    quick,
    machine: await machine(),
    settings: {...N, out: outDir, sections: selected.map(([id]) => id)},
    sections: [],
  }
  log(`exhuman bench (${quick ? 'quick' : 'full'}) → ${outDir}`)
  await d.stop() // a stale bench daemon from an interrupted run
  await d.start()
  for (const [id, title, run] of selected) {
    log(`\n== ${title}`)
    const t0 = now()
    let result: SectionResult
    try {
      result = await run(ctx)
    } catch (error) {
      log(`  FAILED: ${(error as Error).stack}`)
      result = {id, title, rows: [], tables: [], notes: [], seconds: 0, error: (error as Error).message}
      if (!(await d.alive())) await d.start().catch(() => {})
    }
    result.seconds = (now() - t0) / 1000
    results.sections.push(result)
    await writeJson(join(outDir, 'results.json'), results)
  }
  if (previous) {
    const run = new Set(results.sections.map(s => s.id))
    results.sections = [...previous.sections.filter(s => !run.has(s.id)), ...results.sections]
    results.changes = previous.changes
  }
  results.sections.sort((a, b) => ORDER.indexOf(a.id) - ORDER.indexOf(b.id))
  results.machine.loadAvgEnd = loadavg().map(v => Math.round(v * 10) / 10)
  await writeJson(join(outDir, 'results.json'), results)

  const baselineFile = option(args, '--baseline')
  const baseline = baselineFile ? (JSON.parse(await readFile(baselineFile, 'utf8')) as Results) : null
  const markdown = renderReport(results, baseline)
  await writeFile(join(outDir, 'RESULTS.md'), markdown)
  const complete = !quick && results.sections.length === SECTIONS.length && results.sections.every(s => !s.error)
  const report = option(args, '--report') ?? (complete ? join(repo, 'bench', 'RESULTS.md') : null)
  if (report) {
    await writeFile(report, markdown)
    await writeJson(join(dirname(report), 'results.json'), results)
  }
  log(`\nresults: ${join(outDir, 'results.json')}${report ? `\nreport: ${report}` : ''}`)

  if (!args.includes('--keep')) {
    for (const s of (await d.run('session.list').catch(() => ({result: {sessions: []}}))).result.sessions) {
      if (String(s.name).startsWith('bench-') || s.name === 'task')
        await d.run('session.close', {name: s.name, forget: true}).catch(() => {})
    }
    await d.stop()
  }
  release()
  if (results.sections.some(s => s.error)) process.exitCode = 1
}

await main()
