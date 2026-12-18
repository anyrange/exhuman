// Session lifecycle, history, snapshots and batches.
import {access, mkdir, readFile, writeFile} from 'node:fs/promises'
import {dirname, isAbsolute, resolve} from 'node:path'
import {z} from 'zod'
import {ExhError} from '../errors.ts'
import {diffValues, sameState, stateHash} from '../journal.ts'
import {command, filePath} from '../spec.ts'

const sessionName = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/, 'Letters, digits, ".", "_" or "-" (max 64)')
const sessionInfo = z
  .object({
    name: z.string(),
    status: z.string(),
    busy: z.boolean(),
    preset: z.string(),
    characterName: z.string().nullable(),
    revision: z.number(),
    undo: z.number(),
    redo: z.number(),
    snapshots: z.array(z.string()),
  })
  .passthrough()

const noSnapshot = (name: string) =>
  new ExhError('not_found', `No snapshot "${name}".`, 'List them with `exh snapshot.list`.', undefined, {
    kind: 'missing',
    resource: 'snapshot',
    id: name,
  })

const abs = (path: string, cwd?: string) => (isAbsolute(path) ? path : resolve(cwd || process.cwd(), path))

export const sessionCommands = [
  command({
    name: 'session.open',
    group: 'session',
    scope: 'daemon',
    readOnly: false,
    mcp: true,
    summary: 'Open a session: a new character from a preset, a .exhuman project file, or resume a parked one.',
    description: [
      'Starts (or reuses) the warm daemon, loads the editor in a headless browser page and waits until the character is ready.',
      'With only a name, an existing parked or crashed session resumes from its last journaled state.',
      'Presets: "asian" (Petite, the starter body with its outfit) and "neutral" (the unmodified MetaHuman solver body).',
      'Use --path to open a project saved with session.save (.exhuman) or by Humanoit (.humanoit/.ultrahuman/.forma).',
    ].join('\n'),
    input: z.object({
      name: sessionName.optional().describe('Session name (default: --session / EXH_SESSION / "default")'),
      preset: z
        .enum(['asian', 'neutral'])
        .optional()
        .describe('Starting body for a new session (default asian = Petite)'),
      path: filePath.optional().describe('Open this project file instead of a preset'),
      replace: z.boolean().default(false).describe('Discard an existing session with this name'),
    }),
    output: sessionInfo.extend({recovered: z.boolean(), openMs: z.number()}),
    positional: ['name'],
    examples: [
      {cli: 'session.open --name hero', input: {name: 'hero'}},
      {cli: 'session.open --name hero --preset neutral --replace true'},
      {cli: 'session.open --name hero2 --path ./hero.exhuman'},
    ],
    batchable: false,
    async run(env, input) {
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
          await session.evaluate((h: any, b64: string) => h.openProject(b64), bytes.toString('base64'))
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
  }),
  command({
    name: 'session.list',
    group: 'session',
    scope: 'daemon',
    readOnly: true,
    mcp: true,
    summary: 'List live and parked sessions.',
    input: z.object({}),
    output: z.object({sessions: z.array(sessionInfo)}),
    examples: [{cli: 'session.list'}],
    async run(env) {
      return {sessions: await env.services.list()}
    },
  }),
  command({
    name: 'session.info',
    group: 'session',
    scope: 'session',
    readOnly: true,
    summary: 'Status, revision, undo/redo depth, snapshots and the character name of the current session.',
    input: z.object({}),
    output: sessionInfo,
    examples: [{cli: '--session hero session.info'}],
    async run(env) {
      const info = env.session.info({inside: true})
      const engine = env.services.engine.info
      return {...info, engine: engine ? {gpuMode: engine.gpuMode, url: engine.url} : null}
    },
  }),
  command({
    name: 'session.close',
    group: 'session',
    scope: 'daemon',
    readOnly: false,
    batchable: false,
    summary: 'Close a session. Its journal stays parked on disk unless --forget true.',
    input: z.object({
      name: sessionName.optional().describe('Session to close (default: the selected session)'),
      forget: z.boolean().default(false).describe('Also delete its journal, snapshots and parked state'),
    }),
    output: z.object({closed: z.boolean(), forgotten: z.boolean()}),
    positional: ['name'],
    examples: [{cli: 'session.close hero'}, {cli: 'session.close hero --forget true'}],
    async run(env, input) {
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
  }),
  command({
    name: 'session.reset',
    group: 'session',
    scope: 'session',
    readOnly: false,
    summary: 'Replace the character with a fresh preset (undoable).',
    input: z.object({preset: z.enum(['asian', 'neutral']).optional().describe('Preset (default: the session preset)')}),
    output: z.object({preset: z.string()}),
    examples: [{cli: '--session hero session.reset --preset neutral'}],
    async run(env, input) {
      const preset = input.preset ?? env.session.meta.preset ?? 'asian'
      await env.page(async (h: any, key: string) => {
        const engine = await h.modules.engineFor('epic')
        const state = h.modules.stateFor(key, 'epic', engine.library)
        await h.replace(state, {fit: true, keep: false})
      }, preset)
      return {preset}
    },
  }),
  command({
    name: 'session.save',
    group: 'session',
    scope: 'session',
    readOnly: true,
    mcp: true,
    summary: 'Write the character as a .exhuman project file (a ZIP that Humanoit can also open).',
    description:
      'The file contains project.json plus any attached assets, exactly as Humanoit\'s "Editable project" export. Creates the folder and replaces a file that is there. Reopen with `session.open --path`.',
    input: z.object({path: filePath.describe('Destination .exhuman file')}),
    output: z.object({path: z.string(), bytes: z.number(), stateHash: z.string(), replaced: z.boolean()}),
    positional: ['path'],
    examples: [{cli: '--session hero session.save ./hero.exhuman'}],
    async run(env, input) {
      const path = abs(input.path, env.cwd)
      const {base64} = (await env.page((h: any) => h.saveProject())) as {base64: string}
      const bytes = Buffer.from(base64, 'base64')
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
  }),
  command({
    name: 'undo',
    group: 'history',
    scope: 'session',
    readOnly: false,
    journal: false,
    mcp: true,
    batchable: false,
    summary: 'Undo the last N journaled commands (a batch counts as one).',
    input: z.object({steps: z.number().int().min(1).max(200).default(1)}),
    output: z.object({
      undone: z.array(z.object({revision: z.number(), command: z.string()})),
      revision: z.number(),
      stateHash: z.string(),
    }),
    positional: ['steps'],
    examples: [{cli: '--session hero undo'}, {cli: '--session hero undo 3'}],
    async run(env, input) {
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
  }),
  command({
    name: 'redo',
    group: 'history',
    scope: 'session',
    readOnly: false,
    journal: false,
    mcp: true,
    batchable: false,
    summary: 'Redo the last N undone commands.',
    input: z.object({steps: z.number().int().min(1).max(200).default(1)}),
    output: z.object({
      redone: z.array(z.object({revision: z.number(), command: z.string()})),
      revision: z.number(),
      stateHash: z.string(),
    }),
    positional: ['steps'],
    examples: [{cli: '--session hero redo'}],
    async run(env, input) {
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
  }),
  command({
    name: 'history',
    group: 'history',
    scope: 'session',
    readOnly: true,
    summary: 'The journal: undoable and redoable steps with the state paths each one changed.',
    input: z.object({limit: z.number().int().min(1).max(200).default(20)}),
    output: z.object({revision: z.number(), undo: z.array(z.any()), redo: z.array(z.any())}),
    examples: [{cli: '--session hero history'}],
    async run(env, input) {
      return env.session.journal.history(input.limit)
    },
  }),
  command({
    name: 'snapshot.create',
    group: 'snapshot',
    scope: 'session',
    readOnly: true,
    mcp: true,
    batchable: false,
    summary: 'Store the exact current state under a name (kept with the session on disk).',
    input: z.object({name: z.string().min(1).max(64).describe('Snapshot name'), note: z.string().max(200).optional()}),
    output: z.object({name: z.string(), revision: z.number(), stateHash: z.string()}),
    positional: ['name'],
    examples: [{cli: '--session hero snapshot.create before-hair'}],
    async run(env, input) {
      const state = await env.session.readState()
      const snap = env.session.journal.snapshot(input.name, state, input.note)
      await env.session.persist()
      env.session.emit('snapshot.created', {name: input.name})
      return {name: snap.name, revision: snap.revision, stateHash: snap.hash}
    },
  }),
  command({
    name: 'snapshot.list',
    group: 'snapshot',
    scope: 'session',
    readOnly: true,
    summary: 'List snapshots of the current session.',
    input: z.object({}),
    output: z.object({
      snapshots: z.array(
        z.object({
          name: z.string(),
          revision: z.number(),
          stateHash: z.string(),
          at: z.string(),
          note: z.string().optional(),
        }),
      ),
    }),
    examples: [{cli: '--session hero snapshot.list'}],
    async run(env) {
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
  }),
  command({
    name: 'snapshot.restore',
    group: 'snapshot',
    scope: 'session',
    readOnly: false,
    mcp: true,
    batchable: false,
    summary: 'Restore a snapshot exactly (journaled, so it can be undone).',
    input: z.object({name: z.string().min(1).max(64)}),
    output: z.object({name: z.string(), stateHash: z.string(), exact: z.boolean()}),
    positional: ['name'],
    examples: [{cli: '--session hero snapshot.restore before-hair'}],
    async run(env, input) {
      const snap = env.session.journal.snapshots.get(input.name)
      if (!snap) throw noSnapshot(input.name)
      await env.session.restoreState(snap.state)
      env.session.emit('snapshot.restored', {name: snap.name})
      const now = env.session.state
      return {name: snap.name, stateHash: stateHash(now), exact: sameState(now, snap.state)}
    },
  }),
  command({
    name: 'snapshot.delete',
    group: 'snapshot',
    scope: 'session',
    readOnly: true,
    summary: 'Delete a snapshot.',
    input: z.object({name: z.string().min(1).max(64)}),
    output: z.object({deleted: z.boolean()}),
    positional: ['name'],
    examples: [{cli: '--session hero snapshot.delete before-hair'}],
    async run(env, input) {
      const deleted = env.session.journal.snapshots.delete(input.name)
      await env.session.persist()
      if (deleted) env.session.emit('snapshot.deleted', {name: input.name})
      return {deleted}
    },
  }),
  command({
    name: 'snapshot.diff',
    group: 'snapshot',
    scope: 'session',
    readOnly: true,
    summary: 'Compare the current state with a snapshot (value-level diff).',
    input: z.object({name: z.string().min(1).max(64), limit: z.number().int().min(1).max(500).default(60)}),
    output: z.object({equal: z.boolean(), diff: z.array(z.any())}),
    positional: ['name'],
    examples: [{cli: '--session hero snapshot.diff before-hair'}],
    async run(env, input) {
      const snap = env.session.journal.snapshots.get(input.name)
      if (!snap) throw noSnapshot(input.name)
      const now = await env.session.readState()
      return {equal: sameState(now, snap.state), diff: diffValues(snap.state, now, 6, '', input.limit)}
    },
  }),
  command({
    name: 'run',
    group: 'batch',
    scope: 'session',
    readOnly: false,
    mcp: true,
    batchable: false,
    summary: 'Run a list of commands in one session as one atomic journal step (all roll back if one fails).',
    description:
      'Input is {"commands":[{"command":"body.set","input":{...}}, ...]}. From the CLI: `exh run file.json` or `exh run -` (stdin) with a JSON array of {command,input}. Session lifecycle, history and snapshot commands are not allowed inside a batch.',
    input: z.object({
      commands: z
        .array(z.object({command: z.string(), input: z.record(z.string(), z.any()).default({})}))
        .min(1)
        .max(200),
    }),
    output: z.object({results: z.array(z.object({command: z.string(), result: z.any()}))}),
    examples: [
      {
        cli: '--session hero run steps.json',
        input: {
          commands: [
            {command: 'hair.set', input: {style: 'Hair_S_Casual'}},
            {command: 'hair.color', input: {color: '#7b4731'}},
          ],
        },
      },
    ],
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
  }),
]
