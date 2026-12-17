// F. Real GPU (ANGLE/Metal) vs forced SwiftShader (what a Linux server without a
// GPU gets): the same core operations on a daemon restarted in each mode.
import {mkdir, readFile} from 'node:fs/promises'
import {join} from 'node:path'
import {bench, checkGlbFile, checkPng, section, timed, type Ctx, type Measured} from './lib.ts'
import {dressed, orbit} from './output.ts'

export async function gpuSection(ctx: Ctx) {
  const {d, N, log, art} = ctx
  const out = section('gpu', 'F. GPU (Metal) vs software (SwiftShader)')
  const dir = join(art, 'gpu')
  await mkdir(dir, {recursive: true})
  const modes = ['metal', 'swiftshader'] as const
  const results: Record<string, {renderer: string; rows: Record<string, Measured & {fps?: number}>}> = {}
  const S = 'bench-gpu'
  try {
    for (const mode of modes) {
      await d.stop()
      d.extraEnv.EXH_GPU = mode
      await d.start()
      const status = await d.run('daemon.status', {gpu: true})
      const renderer = status.result.gpu?.renderer ?? 'unknown'
      log(`  ${mode}: ${renderer}`)
      const rows: Record<string, Measured & {fps?: number}> = {}
      rows.open = await bench(
        async i => {
          const r = await timed(
            d,
            'session.open',
            {name: `${S}-open-${i < 0 ? 'w' : i}`, preset: 'asian', replace: true},
            undefined,
          )
          await d.run('session.close', {name: `${S}-open-${i < 0 ? 'w' : i}`, forget: true})
          return r
        },
        {n: N.expensive, warmup: 1},
      )
      await dressed(ctx, S)
      rows.bodySet = await bench(i => timed(d, 'body.set', {values: {waist: i & 1 ? 62 : 66}}, S), {
        n: N.cheap,
        warmup: N.warmup,
      })
      rows.render = await bench(
        async i => {
          const path = join(dir, `${mode}-${i & 1}.png`)
          const r = await timed(d, 'render', {view: 'front', width: 768, height: 1024, out: path}, S)
          checkPng(await readFile(path), {width: 768, height: 1024})
          return r
        },
        {n: N.expensive, warmup: N.warmup},
      )
      const o = await orbit(ctx, S, {width: 384, height: 512, count: ctx.quick ? 10 : 30})
      rows.frame = {client: o.client, server: o.server, warmup: 3, fps: o.fps}
      rows.glb = await bench(
        async i => {
          const path = join(dir, `${mode}-${i & 1}.glb`)
          const r = await timed(d, 'export', {format: 'glb', out: path}, S)
          await checkGlbFile(path)
          return r
        },
        {n: N.expensive, warmup: 1},
      )
      await d.run('session.close', {name: S, forget: true})
      results[mode] = {renderer, rows}
    }
  } finally {
    delete d.extraEnv.EXH_GPU
    await d.stop()
    await d.start()
  }
  const labels: [string, string][] = [
    ['open', 'session.open (engine warm)'],
    ['bodySet', 'body.set (one value)'],
    ['render', 'render 768×1024 PNG'],
    ['frame', 'frame 384×512 JPEG (orbit)'],
    ['glb', 'export glb (2048 textures)'],
  ]
  for (const [key, label] of labels) {
    for (const mode of modes) {
      const m = results[mode]!.rows[key]!
      out.rows.push({
        id: `gpu.${mode}.${key}`,
        label: `${mode}: ${label}`,
        includes: 'HTTP keep-alive client wall; server = daemon time',
        client: m.client,
        server: m.server,
        ...(m.fps ? {values: {fps: m.fps}} : {}),
      })
    }
  }
  const g = results.metal!.rows,
    s = results.swiftshader!.rows
  out.tables.push({
    title: 'Metal vs SwiftShader (p50 ms, client wall)',
    columns: ['operation', 'Metal', 'SwiftShader', 'slowdown'],
    rows: [
      ...labels.map(([key, label]) => [
        label,
        g[key]!.client.p50,
        s[key]!.client.p50,
        `${(s[key]!.client.p50 / g[key]!.client.p50).toFixed(1)}×`,
      ]),
      ['frame route frames/s', g.frame!.fps!, s.frame!.fps!, `${(g.frame!.fps! / s.frame!.fps!).toFixed(1)}× fewer`],
    ],
    note: `Renderers: Metal = "${results.metal!.renderer}"; SwiftShader = "${results.swiftshader!.renderer}".`,
  })
  return out
}
