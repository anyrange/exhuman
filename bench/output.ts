// C. Output: stills at several sizes, the contact sheet, the interactive frame
// route during a simulated orbit, and every export format. Every timed render is
// decoded and checked non-blank; every GLB is parsed.
import {mkdir, readFile} from 'node:fs/promises'
import {join} from 'node:path'
import {bench, checkFrame, checkGlbFile, checkPng, HTTP, now, section, stats, timed, type Ctx} from './lib.ts'

export const OUTPUT_SESSION = 'bench-out'

/** A dressed character with a studio groom: the realistic render/export load. */
export async function dressed(ctx: Ctx, name: string) {
  await ctx.d.run('session.open', {name, preset: 'asian', replace: true})
  await ctx.d.run('hair.set', {style: 'Hair_S_Casual', color: '#3b2a20'}, name)
}

/** Orbit the camera around the character: `count` sequential frames, one viewer. */
export async function orbit(
  ctx: Ctx,
  session: string,
  {width, height, count, format = 'jpeg'}: {width: number; height: number; count: number; format?: string},
) {
  const {d} = ctx
  const radius = 3.2,
    target = [0, 0.9, 0]
  const frameAt = (i: number) => {
    const a = (i / count) * Math.PI * 2
    return {
      camera: {position: [Math.sin(a) * radius, 1.2, Math.cos(a) * radius], target},
      width,
      height,
      format,
      quality: 0.82,
      viewer: 'bench',
    }
  }
  // Warm up the size (the first frame after a resize pays ~100 ms).
  for (let i = 0; i < 3; i++) await d.frame(session, frameAt(i))
  // Calibrate the blank floor: the same size looking away from the character (backdrop only).
  const away = {...frameAt(0), camera: {position: [0, 1.2, 3.2], target: [0, 1.2, 9]}}
  const blank = (await d.frame(session, away)).bytes.length
  const client: number[] = [],
    server: number[] = []
  let bytes = 0
  const t0 = now()
  for (let i = 0; i < count; i++) {
    const f = await d.frame(session, frameAt(i))
    if (f.status !== 200) throw new Error(`frame ${i} returned ${f.status}`)
    checkFrame(f.bytes, f.type, width, height, blank * 1.5)
    client.push(f.ms)
    server.push(f.serverMs)
    bytes += f.bytes.length
  }
  const seconds = (now() - t0) / 1000
  // One PNG frame of the same size, decoded, so the route is known to draw the character.
  const png = await d.frame(session, {...frameAt(0), format: 'png'})
  const check = checkPng(png.bytes, {width, height})
  // The guard itself must reject a frame without the character.
  let guardRejectsBlank = false
  try {
    checkPng((await d.frame(session, {...away, format: 'png'})).bytes)
  } catch {
    guardRejectsBlank = true
  }
  return {
    guardRejectsBlank,
    blankBytes: blank,
    client: stats(client),
    server: stats(server),
    fps: Math.round((count / seconds) * 10) / 10,
    meanBytes: Math.round(bytes / count),
    check,
  }
}

export async function outputSection(ctx: Ctx) {
  const {d, N, log, art} = ctx
  const out = section('output', 'C. Output: renders, frames, exports')
  const S = OUTPUT_SESSION
  await dressed(ctx, S)
  const renders = join(art, 'renders'),
    exports = join(art, 'exports')
  await mkdir(renders, {recursive: true})
  await mkdir(exports, {recursive: true})
  const expensive = {n: N.expensive + 2, warmup: N.warmup}

  for (const [w, h] of [
    [512, 512],
    [768, 1024],
    [1024, 1024],
    [2048, 2048],
  ] as const) {
    let check: any
    const m = await bench(async i => {
      const path = join(renders, `render-${w}x${h}-${i < 0 ? 'warm' : i % 2}.png`)
      const r = await timed(d, 'render', {view: i & 1 ? 'three-quarter' : 'front', width: w, height: h, out: path}, S)
      check = checkPng(await readFile(path), {width: w, height: h})
      return r
    }, expensive)
    out.rows.push({
      id: `render.${w}x${h}`,
      label: `render ${w}×${h} PNG`,
      includes: `${HTTP}. Editor photo path at that size + PNG encode in Chrome + base64 to the daemon + file write. Each PNG decoded and checked non-blank after timing`,
      client: m.client,
      server: m.server,
      values: {bytes: check.bytes, distinctColors: check.distinctColors, foreground: check.foreground},
    })
    log(`  render ${w}x${h}: p50 ${m.client.p50} ms, ${check.bytes} B`)
  }
  {
    let check: any
    const m = await bench(
      async i => {
        const path = join(renders, `sheet-${i < 0 ? 'warm' : i % 2}.png`)
        const r = await timed(d, 'render.sheet', {out: path}, S)
        check = checkPng(await readFile(path), {width: 5 * 384, height: 512 + Math.round(512 * 0.07)})
        return r
      },
      {n: N.expensive, warmup: 1},
    )
    out.rows.push({
      id: 'render.sheet',
      label: 'render.sheet (5 views, 384×512 tiles)',
      includes: `${HTTP}. Five renders + composition in the page + PNG encode + write; checked non-blank`,
      client: m.client,
      server: m.server,
      values: {bytes: check.bytes, width: check.width, height: check.height},
    })
  }

  // The frame route, as the web UI uses it while orbiting.
  const count = ctx.quick ? 20 : 60
  for (const [label, w, h] of [
    ['draft', 384, 512],
    ['full', 768, 1024],
    ['large', 1152, 1536],
  ] as const) {
    const o = await orbit(ctx, S, {width: w, height: h, count})
    out.rows.push({
      id: `frame.${label}`,
      label: `frame route ${label} ${w}×${h} JPEG, orbit of ${count} frames`,
      includes:
        'POST /v1/sessions/:name/frame, sequential (one in flight), client wall to last byte; server = X-Exh-Frame-Ms. JPEG markers checked per frame and size > 1.5× an empty-backdrop frame of the same size; one PNG frame decoded and checked non-blank',
      client: o.client,
      server: o.server,
      values: {
        fps: o.fps,
        meanBytes: o.meanBytes,
        emptyBackdropBytes: o.blankBytes,
        guardRejectsEmptyFrame: o.guardRejectsBlank ? 'yes' : 'no',
      },
    })
    log(`  frame ${label}: ${o.fps} fps, p50 ${o.client.p50} ms`)
  }
  out.tables.push({
    title: 'Sustained frame rate during a simulated orbit',
    columns: ['size', 'frames', 'frames/s', 'p50 ms', 'p95 ms', 'mean JPEG bytes'],
    rows: out.rows
      .filter(r => r.id.startsWith('frame.'))
      .map(r => [
        r.label.split(' ').slice(2, 4).join(' '),
        r.client!.n,
        r.values!.fps as number,
        r.client!.p50,
        r.client!.p95,
        r.values!.meanBytes as number,
      ]),
  })

  // Exports.
  const formats: [string, Record<string, unknown>, string][] = [
    ['glb', {}, 'glb (default texture size 2048)'],
    ['glb', {resolution: 1024}, 'glb --resolution 1024'],
    ['obj', {}, 'obj'],
    ['csv', {}, 'csv (measurements)'],
    ['project', {}, 'project (.humanoit)'],
  ]
  for (const [format, extra, label] of formats) {
    let bytes = 0,
      glb: any = null
    const m = await bench(
      async i => {
        const ext = format === 'project' ? 'humanoit' : format
        const path = join(exports, `export-${format}${extra.resolution ?? ''}-${i & 1}.${ext}`)
        const r = await timed(d, 'export', {format, out: path, ...extra}, S)
        bytes = r.result.bytes
        if (format === 'glb') glb = await checkGlbFile(path)
        return r
      },
      {n: N.expensive, warmup: 1},
    )
    out.rows.push({
      id: `export.${format}${extra.resolution ?? ''}`,
      label: `export ${label}`,
      includes: `${HTTP}. The editor's export code, file bytes base64 to the daemon, write${format === 'glb' ? ', GLB summary; parsed again after timing' : ''}`,
      client: m.client,
      server: m.server,
      values: {
        bytes,
        ...(glb
          ? {meshes: glb.meshes, skins: glb.skins, joints: glb.joints[0], materials: glb.materials, images: glb.images}
          : {}),
      },
    })
    log(`  export ${label}: p50 ${m.client.p50} ms, ${bytes} B`)
  }
  out.tables.push({
    title: 'Export sizes',
    columns: ['format', 'p50 ms', 'bytes', 'meshes', 'skins', 'joints', 'images'],
    rows: out.rows
      .filter(r => r.id.startsWith('export.'))
      .map(r => [
        r.label.replace('export ', ''),
        r.client!.p50,
        r.values!.bytes as number,
        (r.values!.meshes as number) ?? '',
        (r.values!.skins as number) ?? '',
        (r.values!.joints as number) ?? '',
        (r.values!.images as number) ?? '',
      ]),
  })
  return out
}
