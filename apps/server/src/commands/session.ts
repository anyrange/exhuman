// Session lifecycle, history, snapshots and batches.
import {access, mkdir, readFile, writeFile} from 'node:fs/promises'
import {dirname, isAbsolute, resolve} from 'node:path'
import {ExhError} from '../errors.ts'
import {diffValues, sameState, stateHash} from '../journal.ts'
import type {Handlers} from './handler.ts'

const noSnapshot = (name: string) =>
  new ExhError('not_found', `No snapshot "${name}".`, 'List them with `exh snapshot.list`.', undefined, {
    kind: 'missing',
    resource: 'snapshot',
    id: name,
  })

const abs = (path: string, cwd?: string) => (isAbsolute(path) ? path : resolve(cwd || process.cwd(), path))

export const sessionHandlers: Handlers = {
  async 'session.open'(env, input) {
    const manager = env.services
    const name = input.name ?? env.sessionName ?? 'default'
    const exists = manager.sessions.has(name) || (await manager.list()).some((s: any) => s.name === name)
    if (exists && (input.preset || input.path) && !input.replace) {
      throw new ExhError(
        'session_exists',
        `Session "${name}" already exists.`,
        `Resume it with \`exh session.open --name ${name}\`, or start over with --replace true.`,
        undefined,
        {kind: 'sessionExists', session: name, live: manager.sessions.has(name)},
      )
    }
    const t0 = Date.now()
    const {session, recovered} = await manager.open(name, {
      preset: input.preset ?? 'asian',
      replace: input.replace || !!input.path || !!input.preset,
    })
    if (input.path) {
      const path = abs(input.path, env.cwd)
      const bytes = await readFile(path).catch(() => {
        throw new ExhError('not_found', `Cannot read ${path}.`, undefined, undefined, {
          kind: 'missing',
          resource: 'projectFile',
          id: path,
        })
      })
      await session.enqueue(async () => {
        await session.openProject(bytes)
        const state = await session.readState()
        // The project names its own starting body; the page was booted from the default one.
        if (typeof state.preset === 'string') session.meta.preset = state.preset
        session.meta.source = path
        session.journal.clear()
        await session.persist()
      })
    }
    return {...session.info(), recovered, openMs: Date.now() - t0}
  },
  async 'session.list'(env) {
    return {sessions: await env.services.list()}
  },
  async 'session.info'(env) {
    const info = env.session.info({inside: true})
    const engine = env.services.engine.info
    return {...info, engine: engine ? {gpuMode: engine.gpuMode, url: engine.url} : null}
  },
  async 'session.close'(env, input) {
    const name = input.name ?? env.sessionName
    if (!name)
      throw new ExhError('no_session', 'Which session?', 'Pass a name or --session.', undefined, {
        kind: 'session',
        session: null,
        reason: 'notSelected',
      })
    const closed = await env.services.close(name, {forget: input.forget})
    return {closed, forgotten: input.forget}
  },
  async 'session.reset'(env, input) {
    const preset = input.preset ?? env.session.meta.preset ?? 'asian'
    await env.session.resetPreset(preset)
    return {preset}
  },
  async 'session.save'(env, input) {
    const path = abs(input.path, env.cwd)
    const {bytes} = await env.session.saveProject()
    const replaced = await access(path).then(
      () => true,
      () => false,
    )
    await mkdir(dirname(path), {recursive: true})
    await writeFile(path, bytes)
    env.session.meta.savedPath = path
    env.services.files.add(path)
    await env.session.persist()
    return {path, bytes: bytes.length, stateHash: stateHash(env.session.state), replaced}
  },
  async undo(env, input) {
    const done = await env.session.undo(input.steps, env.client)
    if (!done.length)
      throw new ExhError('not_found', 'Nothing to undo.', undefined, undefined, {
        kind: 'missing',
        resource: 'undo',
        id: env.session.name,
      })
    return {
      undone: done.map((e: any) => ({revision: e.revision, command: e.command})),
      revision: env.session.journal.revision,
      stateHash: stateHash(env.session.state),
    }
  },
  async redo(env, input) {
    const done = await env.session.redo(input.steps, env.client)
    if (!done.length)
      throw new ExhError('not_found', 'Nothing to redo.', undefined, undefined, {
        kind: 'missing',
        resource: 'redo',
        id: env.session.name,
      })
    return {
      redone: done.map((e: any) => ({revision: e.revision, command: e.command})),
      revision: env.session.journal.revision,
      stateHash: stateHash(env.session.state),
    }
  },
  async history(env, input) {
    return env.session.journal.history(input.limit)
  },
  async 'snapshot.create'(env, input) {
    const state = await env.session.readState()
    const snap = env.session.journal.snapshot(input.name, state, input.note)
    await env.session.persist()
    env.session.emit('snapshot.created', {name: input.name})
    return {name: snap.name, revision: snap.revision, stateHash: snap.hash}
  },
  async 'snapshot.list'(env) {
    return {
      snapshots: [...env.session.journal.snapshots.values()].map((s: any) => ({
        name: s.name,
        revision: s.revision,
        stateHash: s.hash,
        at: s.at,
        note: s.note,
      })),
    }
  },
  async 'snapshot.restore'(env, input) {
    const snap = env.session.journal.snapshots.get(input.name)
    if (!snap) throw noSnapshot(input.name)
    await env.session.restoreState(snap.state)
    env.session.emit('snapshot.restored', {name: snap.name})
    const now = env.session.state
    return {name: snap.name, stateHash: stateHash(now), exact: sameState(now, snap.state)}
  },
  async 'snapshot.delete'(env, input) {
    const deleted = env.session.journal.snapshots.delete(input.name)
    await env.session.persist()
    if (deleted) env.session.emit('snapshot.deleted', {name: input.name})
    return {deleted}
  },
  async 'snapshot.diff'(env, input) {
    const snap = env.session.journal.snapshots.get(input.name)
    if (!snap) throw noSnapshot(input.name)
    const now = await env.session.readState()
    return {equal: sameState(now, snap.state), diff: diffValues(snap.state, now, 6, '', input.limit)}
  },
  async run(env, input) {
    const results = []
    for (const [i, step] of input.commands.entries()) {
      try {
        results.push({command: step.command, result: await env.call(step.command, step.input)})
      } catch (error) {
        if (error instanceof ExhError) {
          error.step = {index: i + 1, command: step.command}
          error.message = `Step ${i + 1} (${step.command}) failed: ${error.message}. The whole batch was rolled back.`
          throw error
        }
        throw error
      }
    }
    return {results}
  },
}
