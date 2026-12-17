// B. Per-command latency on a warm session, over HTTP (what MCP and the web UI
// use; the CLI adds a process start, measured in D). Each command group starts
// from a fresh session so the journal depth is the same for every command;
// the effect of a deep journal is measured separately at the end.
import {stat} from 'node:fs/promises'
import {bench, HTTP, section, stats, timed, type Ctx, type Row} from './lib.ts'

const S = 'bench-cmd'

export async function commandsSection(ctx: Ctx) {
  const {d, N, log} = ctx
  const out = section('commands', 'B. Per-command latency (warm session)')
  const fresh = async () => {
    await d.run('session.open', {name: S, preset: 'asian', replace: true})
  }
  const cheap = {n: N.cheap, warmup: N.warmup}
  const row = (
    id: string,
    label: string,
    m: Awaited<ReturnType<typeof bench>>,
    includes = HTTP,
    values?: Record<string, unknown>,
  ): Row => {
    const r: Row = {id, label, includes, client: m.client, server: m.server, values}
    out.rows.push(r)
    log(`  ${label}: p50 ${m.client.p50} ms (server ${m.server?.p50 ?? '-'} ms)`)
    return r
  }
  const alternate =
    <T>(a: T, b: T) =>
    (i: number) =>
      i & 1 ? a : b

  await fresh()
  // Reads.
  row(
    'session.info',
    'session.info (daemon only, no page call)',
    await bench(() => timed(d, 'session.info', {}, S), cheap),
  )
  row('state.get.path', 'state.get --path name', await bench(() => timed(d, 'state.get', {path: 'name'}, S), cheap))
  row('state.get.full', 'state.get (whole state, depth 2)', await bench(() => timed(d, 'state.get', {}, S), cheap))
  row('body.params', 'body.params', await bench(() => timed(d, 'body.params', {}, S), cheap))
  row('body.measure', 'body.measure', await bench(() => timed(d, 'body.measure', {}, S), cheap))
  row('catalog.list', 'catalog.list (all kinds)', await bench(() => timed(d, 'catalog.list', {}, S), cheap))

  // Body edits.
  await fresh()
  const waist = alternate(62, 66)
  row(
    'body.set.one',
    'body.set waist=… (one value)',
    await bench(i => timed(d, 'body.set', {values: {waist: waist(i)}}, S), cheap),
  )
  await fresh()
  row(
    'body.set.many',
    'body.set waist, hip, chest, thigh (4 values)',
    await bench(
      i =>
        timed(
          d,
          'body.set',
          {values: {waist: waist(i), hip: i & 1 ? 92 : 96, chest: i & 1 ? 86 : 90, thigh: i & 1 ? 50 : 53}},
          S,
        ),
      cheap,
    ),
  )
  await fresh()
  row(
    'body.set.pins',
    'body.set waist=… --pin height,hip',
    await bench(i => timed(d, 'body.set', {values: {waist: waist(i)}, pin: ['height', 'hip']}, S), cheap),
  )

  // Face.
  await fresh()
  row(
    'face.set',
    'face.set noseLength, jawWidth',
    await bench(
      i => timed(d, 'face.set', {values: {noseLength: i & 1 ? 20 : -10, jawWidth: i & 1 ? -15 : 10}}, S),
      cheap,
    ),
  )
  row(
    'face.expression',
    'face.expression smile / neutral',
    await bench(i => timed(d, 'face.expression', {preset: i & 1 ? 'smile' : 'neutral'}, S), cheap),
  )

  // Hair.
  await fresh()
  row(
    'hair.set',
    'hair.set (alternating the two studio grooms)',
    await bench(i => timed(d, 'hair.set', {style: i & 1 ? 'Hair_S_Casual' : 'Hair_M_BobStraight'}, S), cheap),
  )
  row(
    'hair.color',
    'hair.color',
    await bench(i => timed(d, 'hair.color', {color: i & 1 ? '#2b1a12' : '#975b3d'}, S), cheap),
  )

  // Clothing: add and remove alternate on the same garment.
  await fresh()
  const add: number[] = [],
    addServer: number[] = [],
    remove: number[] = [],
    removeServer: number[] = []
  for (let i = -N.warmup; i < N.cheap; i++) {
    const a = await timed(d, 'clothing.add', {garment: 'hoodie'}, S)
    const r = await timed(d, 'clothing.remove', {garment: 'hoodie'}, S)
    if (i < 0) continue
    add.push(a.ms)
    addServer.push(a.serverMs!)
    remove.push(r.ms)
    removeServer.push(r.serverMs!)
  }
  row('clothing.add', 'clothing.add hoodie', {client: stats(add), server: stats(addServer), warmup: N.warmup})
  row('clothing.remove', 'clothing.remove hoodie', {
    client: stats(remove),
    server: stats(removeServer),
    warmup: N.warmup,
  })
  await d.run('clothing.add', {garment: 'hoodie'}, S)
  row(
    'clothing.dye',
    'clothing.dye hoodie (whole garment)',
    await bench(i => timed(d, 'clothing.dye', {garment: 'hoodie', color: i & 1 ? '#7a2e2e' : '#2e4a7a'}, S), cheap),
  )

  // Pose.
  await fresh()
  row(
    'pose.set',
    'pose.set contrapposto / relaxed',
    await bench(i => timed(d, 'pose.set', {pose: i & 1 ? 'contrapposto' : 'relaxed'}, S), cheap),
  )

  // Undo / redo of body.set steps, compared with the forward edit on the same journal.
  await fresh()
  const steps = N.cheap + N.warmup
  for (let i = 0; i < steps; i++) await d.run('body.set', {values: {waist: 61 + (i % 2) * 5}}, S)
  row('undo', 'undo (one body.set step)', await bench(() => timed(d, 'undo', {}, S), cheap))
  row('redo', 'redo (one body.set step)', await bench(() => timed(d, 'redo', {}, S), cheap))

  // Snapshots: two distinct states, restore alternates between them.
  await fresh()
  row(
    'snapshot.create',
    'snapshot.create',
    await bench(i => timed(d, 'snapshot.create', {name: `s${i & 1}`}, S), cheap),
  )
  await d.run('snapshot.create', {name: 'a'}, S)
  await d.run('body.set', {values: {waist: 70}}, S)
  await d.run('hair.color', {color: '#aa3322'}, S).catch(() => {})
  await d.run('snapshot.create', {name: 'b'}, S)
  row(
    'snapshot.restore',
    'snapshot.restore (alternating two states)',
    await bench(i => timed(d, 'snapshot.restore', {name: i & 1 ? 'a' : 'b'}, S), cheap),
  )

  // Batch of 10 edits vs the same 10 as separate calls.
  const ten = (i: number) => [
    {command: 'body.set', input: {values: {waist: i & 1 ? 62 : 66}}},
    {command: 'body.set', input: {values: {hip: i & 1 ? 92 : 96}}},
    {command: 'body.set', input: {values: {chest: i & 1 ? 86 : 90}}},
    {command: 'face.set', input: {values: {noseLength: i & 1 ? 20 : -10}}},
    {command: 'face.set', input: {values: {jawWidth: i & 1 ? -15 : 10}}},
    {command: 'hair.color', input: {color: i & 1 ? '#2b1a12' : '#975b3d'}},
    {command: 'clothing.dye', input: {garment: 'hoodie', color: i & 1 ? '#7a2e2e' : '#2e4a7a'}},
    {command: 'pose.set', input: {pose: i & 1 ? 'contrapposto' : 'relaxed'}},
    {command: 'face.expression', input: {preset: i & 1 ? 'smile' : 'neutral'}},
    {command: 'body.set', input: {values: {thigh: i & 1 ? 50 : 53}}},
  ]
  await fresh()
  await d.run('hair.set', {style: 'Hair_S_Casual'}, S)
  await d.run('clothing.add', {garment: 'hoodie'}, S)
  const nBatch = Math.max(5, Math.round(N.cheap / 2))
  const batch = await bench(i => timed(d, 'run', {commands: ten(i)}, S), {n: nBatch, warmup: N.warmup})
  row('batch.run10', '`run` batch of 10 edits (one journal step)', batch)
  const separate = await bench(
    async i => {
      let ms = 0,
        serverMs = 0
      for (const step of ten(i)) {
        const r = await timed(d, step.command, step.input, S)
        ms += r.ms
        serverMs += r.serverMs!
      }
      return {ms, serverMs}
    },
    {n: nBatch, warmup: N.warmup},
  )
  row('batch.separate10', 'the same 10 edits as 10 separate calls (sum)', separate)
  out.notes.push(
    `A batch of 10 edits took ${batch.client.p50} ms vs ${separate.client.p50} ms as 10 calls (p50): ${(separate.client.p50 / batch.client.p50).toFixed(1)}× — the batch reads and journals the state once instead of 10 times.`,
  )

  // Journal depth: the per-session journal holds up to 200 full before/after states and is persisted on every edit.
  await fresh()
  const shallow = await bench(i => timed(d, 'body.set', {values: {waist: waist(i)}}, S), cheap)
  for (let i = 0; i < 200; i++) await d.run('body.set', {values: {waist: 61 + (i % 3) * 3}}, S)
  const deep = await bench(i => timed(d, 'body.set', {values: {waist: waist(i)}}, S), cheap)
  row('journal.shallow', 'body.set with an almost empty journal (≤ 30 steps)', shallow)
  row('journal.deep', 'body.set with a full journal (200 steps)', deep)
  const size = (await stat(`${d.home}/sessions/${S}/session.json`)).size
  out.notes.push(
    `Session file with a full journal: ${(size / 1048576).toFixed(1)} MB, rewritten on every journaled edit.`,
  )
  out.rows.at(-1)!.values = {sessionFileMb: Math.round(size / 104857.6) / 10}

  await d.run('session.close', {name: S, forget: true})
  return out
}
