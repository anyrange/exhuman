// A. Lifecycle: CLI start-up, cold start (no daemon) to a ready session and its
// breakdown, warm opens, parked-session resume, save, close and idle memory.
import {join} from 'node:path'
import {mkdir} from 'node:fs/promises'
import {bench, HTTP, memory, now, section, stats, timed, type Ctx, type Memory} from './lib.ts'

export async function lifecycleSection(ctx: Ctx) {
  const {d, N, log} = ctx
  const out = section('lifecycle', 'A. Lifecycle')

  // CLI start-up alone: node + type stripping + the command registry, no daemon call.
  const version = await bench(async () => ({ms: (await d.cli(['--version'])).ms}), {n: N.cheap, warmup: N.warmup})
  out.rows.push({
    id: 'cli.version',
    label: '`exh --version` (CLI process start-up only)',
    includes:
      'fresh `node apps/server/bin/exh.mjs` process: Node start, TypeScript stripping, command registry import, exit',
    client: version.client,
  })

  // Daemon spawn alone: no daemon → `exh daemon.status --gpu false` answered.
  const spawn: number[] = []
  for (let i = 0; i < N.expensive; i++) {
    await d.stop()
    spawn.push(await d.start())
  }
  out.rows.push({
    id: 'daemon.spawn',
    label: 'cold `exh daemon.status` (spawns the daemon)',
    includes:
      'CLI start + detached daemon spawn + daemon.json + health poll (100 ms steps) + one HTTP call; no Vite, no Chrome',
    client: stats(spawn),
  })
  const fresh = await memory(d.info!.pid)

  // Cold: no daemon running → one `exh session.open` → ready session.
  const cold: number[] = [],
    phases = {
      rest: [] as number[],
      vite: [] as number[],
      chrome: [] as number[],
      page: [] as number[],
      hook: [] as number[],
      open: [] as number[],
    }
  for (let i = 0; i < N.expensive; i++) {
    await d.stop()
    const t0 = now()
    const r = await d.cliOk(['session.open', `bench-cold`, '--preset', 'asian', '--replace'])
    const total = now() - t0
    cold.push(total)
    const status = await d.run('daemon.status', {gpu: false})
    const engine = status.result.engine
    const p = r.json.openPhases ?? {}
    phases.open.push(r.json.openMs)
    phases.rest.push(total - r.json.openMs)
    phases.vite.push(engine.viteMs)
    phases.chrome.push(engine.browserMs)
    phases.page.push(p.pageMs ?? NaN)
    phases.hook.push(p.hookMs ?? NaN)
    log(
      `  cold open ${Math.round(total)} ms (vite ${engine.viteMs}, chrome ${engine.browserMs}, page ${p.pageMs}, hook ${p.hookMs})`,
    )
  }
  out.rows.push({
    id: 'cold.open',
    label: 'cold `exh session.open` (no daemon) → ready session',
    includes:
      'everything an agent waits for on a cold machine-warm disk: CLI start, daemon spawn, Vite dev server, Chrome launch, editor page load to its ready signal, hook install, first state read',
    client: stats(cold),
  })
  const breakdown: [string, string, number[]][] = [
    ['CLI start + daemon spawn + HTTP', 'cold total − session.open server time', phases.rest],
    ['Vite dev server (in-process, backend mode)', 'engine.viteMs', phases.vite],
    ['Chrome launch (headless, Metal)', 'engine.browserMs', phases.chrome],
    ['Editor page load → ready signal', 'openPhases.pageMs (goto, modules, character files, first solve)', phases.page],
    ['Hook install + first state read', 'openPhases.hookMs', phases.hook],
  ]
  out.tables.push({
    title: 'Cold start breakdown (per run, then p50 / min / max over runs)',
    columns: ['phase', 'source', 'p50 ms', 'min', 'max'],
    rows: breakdown.map(([name, src, v]) => {
      const s = stats(v)
      return [name, src, s.p50, s.min, s.max]
    }),
  })

  // Warm: second session open while the engine is up.
  const warm = await bench(
    async i => {
      const name = `bench-warm-${i < 0 ? 'w' : i}`
      const r = await timed(d, 'session.open', {name, preset: 'asian', replace: true}, undefined)
      await d.run('session.close', {name, forget: true})
      return r
    },
    {n: N.expensive, warmup: 1},
  )
  out.rows.push({
    id: 'warm.open',
    label: 'session.open (new session, engine warm)',
    includes: `${HTTP}. New browser context + page, editor load, hook, first state read`,
    client: warm.client,
    server: warm.server,
  })

  // Park + resume.
  const P = 'bench-park'
  await d.run('session.open', {name: P, preset: 'asian', replace: true})
  await d.run('body.set', {values: {waist: 64}}, P)
  await d.run('hair.set', {style: 'Hair_S_Casual'}, P)
  const close: number[] = [],
    closeServer: number[] = [],
    resume: number[] = [],
    resumeServer: number[] = []
  for (let i = -1; i < N.expensive; i++) {
    const c = await timed(d, 'session.close', {name: P}, undefined)
    const r = await timed(d, 'session.open', {name: P}, undefined)
    if (!r.result.recovered) throw new Error('parked session did not resume from its journal')
    if (i < 0) continue
    close.push(c.ms)
    closeServer.push(c.serverMs!)
    resume.push(r.ms)
    resumeServer.push(r.serverMs!)
  }
  out.rows.push({
    id: 'resume',
    label: 'session.open of a parked session (resume from disk)',
    includes: `${HTTP}. Page open + exact state restore from the journal + verification`,
    client: stats(resume),
    server: stats(resumeServer),
  })
  out.rows.push({
    id: 'close',
    label: 'session.close (park)',
    includes: `${HTTP}. Persist + close the browser context`,
    client: stats(close),
    server: stats(closeServer),
  })

  const dir = join(ctx.art, 'projects')
  await mkdir(dir, {recursive: true})
  const save = await bench(i => timed(d, 'session.save', {path: join(dir, `save-${i & 1}.exhuman`)}, P), {
    n: N.cheap,
    warmup: N.warmup,
  })
  out.rows.push({
    id: 'save',
    label: 'session.save (.exhuman project)',
    includes: `${HTTP}. Editor bundles the project ZIP, base64 to the daemon, file write`,
    client: save.client,
    server: save.server,
  })
  const one = await memory(d.info!.pid)
  await d.run('session.close', {name: P, forget: true})
  await d.run('session.close', {name: 'bench-cold', forget: true})
  const idle = await memory(d.info!.pid)

  const memRow = (name: string, m: Memory) => [
    name,
    m.daemonRssMb,
    m.helpersRssMb,
    m.chrome.browserRssMb,
    m.chrome.gpuRssMb,
    m.chrome.gpuFootprintMb ?? '-',
    m.chrome.renderers,
    m.chrome.rendererRssMb,
    m.totalRssMb,
    m.totalFootprintMb ?? '-',
  ]
  out.tables.push({
    title: 'Daemon memory (MB)',
    columns: [
      'state',
      'daemon RSS (node + Vite)',
      'esbuild',
      'Chrome browser',
      'GPU proc RSS',
      'GPU proc footprint',
      'renderers',
      'renderer RSS',
      'total RSS',
      'total footprint',
    ],
    rows: [
      memRow('just started (no engine)', fresh),
      memRow('engine + 1 session', one),
      memRow('engine warm, 0 sessions (idle)', idle),
    ],
    note: 'RSS from `ps`; footprint is macOS phys_footprint (`footprint`), which also counts GPU (IOAccelerator) memory that RSS misses.',
  })
  return out
}
