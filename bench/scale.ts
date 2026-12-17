// E. Concurrency and scale: 1, 2, 4, 8 live sessions. Memory per session, time to
// open them all at once, and latency/throughput while every session runs an
// edit + render loop at the same time.
import {mkdir, readFile} from 'node:fs/promises'
import {join} from 'node:path'
import {checkPng, memory, now, section, stats, type Ctx, type Row} from './lib.ts'

export async function scaleSection(ctx: Ctx) {
  const {d, log, art} = ctx
  const out = section('scale', 'E. Concurrency and scale')
  const levels = ctx.quick ? [1, 2, 4] : [1, 2, 4, 8]
  const loops = ctx.quick ? 4 : 10
  const dir = join(art, 'scale')
  await mkdir(dir, {recursive: true})
  const base = await memory(d.info!.pid)
  const table: (string | number)[][] = []

  for (const k of levels) {
    const names = Array.from({length: k}, (_, i) => `bench-scale-${i}`)
    const t0 = now()
    await Promise.all(names.map(name => d.run('session.open', {name, preset: 'asian', replace: true})))
    const openAll = now() - t0
    // One warm-up iteration per session (first render at a new size resizes the page).
    await Promise.all(
      names.map(name =>
        d.run('render', {view: 'front', width: 512, height: 683, out: join(dir, `${name}-warm.png`)}, name),
      ),
    )
    const opened = await memory(d.info!.pid)

    const edit: number[] = [],
      editServer: number[] = [],
      render: number[] = [],
      renderServer: number[] = [],
      paths: string[] = []
    const t1 = now()
    await Promise.all(
      names.map(async (name, s) => {
        for (let i = 0; i < loops; i++) {
          const e = await d.run('body.set', {values: {waist: (i + s) & 1 ? 62 : 66}}, name)
          edit.push(e.ms)
          editServer.push(e.serverMs)
          const path = join(dir, `${name}-${i % 2}.png`)
          const r = await d.run('render', {view: 'front', width: 512, height: 683, out: path}, name)
          render.push(r.ms)
          renderServer.push(r.serverMs)
          if (i === loops - 1) paths.push(path)
        }
      }),
    )
    const seconds = (now() - t1) / 1000
    const peak = await memory(d.info!.pid)
    for (const path of paths) checkPng(await readFile(path), {width: 512, height: 683})
    const throughput = Math.round(((k * loops) / seconds) * 100) / 100
    const per = (a: number | null, b: number | null) => (a === null || b === null ? '-' : Math.round((a - b) / k))
    const rows: Row[] = [
      {
        id: `scale.${k}.edit`,
        label: `${k} session(s): body.set under load`,
        includes: 'HTTP keep-alive, every session looping body.set + render 512×683 concurrently',
        client: stats(edit),
        server: stats(editServer),
      },
      {
        id: `scale.${k}.render`,
        label: `${k} session(s): render 512×683 under load`,
        includes: 'same loop; last PNG of each session decoded and checked non-blank',
        client: stats(render),
        server: stats(renderServer),
      },
    ]
    out.rows.push(...rows)
    table.push([
      k,
      Math.round(openAll),
      opened.totalRssMb,
      opened.totalFootprintMb ?? '-',
      per(opened.totalFootprintMb, base.totalFootprintMb),
      Math.round(opened.chrome.rendererRssMb / k),
      opened.chrome.gpuFootprintMb ?? '-',
      peak.totalFootprintMb ?? '-',
      rows[0]!.client!.p50,
      rows[0]!.client!.p95,
      rows[1]!.client!.p50,
      rows[1]!.client!.p95,
      throughput,
      Math.round((throughput / k) * 100) / 100,
    ])
    log(
      `  ${k} sessions: open-all ${Math.round(openAll)} ms, footprint ${opened.totalFootprintMb} MB, ${throughput} loops/s, render p50 ${rows[1]!.client!.p50} ms`,
    )
    await Promise.all(names.map(name => d.run('session.close', {name, forget: true})))
  }
  out.tables.push({
    title: `Sessions open at once (each loop = body.set + render 512×683; ${loops} loops per session, all sessions concurrently)`,
    columns: [
      'sessions',
      'open all at once ms',
      'total RSS MB',
      'total footprint MB',
      'footprint per session MB',
      'renderer RSS per session MB',
      'GPU proc footprint MB',
      'peak footprint MB',
      'edit p50',
      'edit p95',
      'render p50',
      'render p95',
      'loops/s (all)',
      'loops/s per session',
    ],
    rows: table,
    note: `Baseline with the engine warm and no sessions: ${base.totalRssMb} MB RSS, ${base.totalFootprintMb ?? '-'} MB footprint. "Per session" = (total − baseline) / sessions.`,
  })
  return out
}
