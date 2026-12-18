// Commands that run in the CLI process (guide, describe, setup, doctor, logs)
// or in the daemon without a session (daemon.status / daemon.stop).
import {readFile} from 'node:fs/promises'
import {z} from 'zod'
import type {Manager} from '../daemon/manager.ts'
import {ExhError} from '../errors.ts'
import {paths} from '../paths.ts'
import {command, fields, jsonSchema, type AnyCommand} from '../spec.ts'
import {VERSION} from '../version.ts'

export function describeCommand(def: AnyCommand, verbose = true) {
  const out: Record<string, unknown> = {
    name: def.name,
    group: def.group,
    summary: def.summary,
    scope: def.scope,
    readOnly: def.readOnly,
  }
  if (!verbose) return out
  if (def.description) out.description = def.description
  out.arguments = fields(def.input).map(f => ({
    name: f.key,
    type: f.kind === 'enum' ? f.values!.join('|') : f.kind === 'array' ? `${f.item}[]` : f.kind,
    required: !f.optional,
    default: f.defaultValue,
    description: f.description,
  }))
  if (def.positional?.length) out.positional = def.positional
  if (def.assignments) out.assignments = `bare key=value arguments fill "${def.assignments}"`
  out.inputSchema = jsonSchema(def.input, 'input')
  out.outputSchema = jsonSchema(def.output, 'output')
  if (def.examples?.length)
    out.examples = def.examples.map(e => ({
      cli: `exh ${e.cli}`,
      ...(e.input ? {input: e.input} : {}),
      ...(e.note ? {note: e.note} : {}),
    }))
  if (def.notices?.length) out.notices = def.notices
  if (!def.readOnly && def.scope === 'session')
    out.journal = 'Journaled: undo/redo, atomic in `run` batches, returns {changed, diff, revision}.'
  return out
}

/** What `daemon.status` reports; the RPC server serves the same facts. */
export async function daemonStatus(m: Manager, input: {gpu: boolean; setup: boolean}) {
  const gpu = input.gpu ? await m.engine.probeGpu().catch((e: Error) => ({error: e.message})) : undefined
  let setup: unknown
  if (input.setup) {
    const {checkSetup} = await import('../setup.ts')
    setup = await checkSetup()
      .then(s => ({
        ready: s.ready,
        root: s.root,
        missing: s.groups.filter(g => !g.ready).map(g => g.title || g.id),
        tools: s.tools,
      }))
      .catch((e: Error) => ({ready: false, error: e.message}))
  }
  return {
    ...(setup ? {setup} : {}),
    viewers: m.viewers,
    version: VERSION,
    pid: process.pid,
    uptimeSeconds: Math.round((Date.now() - m.startedAt) / 1000),
    home: paths().home,
    engine: m.engine.info,
    gpu,
    sessions: (await m.list()).map((s: any) => ({name: s.name, status: s.status, revision: s.revision})),
    idleShutdownSeconds: m.idleShutdownSeconds,
    sessionIdleSeconds: m.sessionIdleSeconds,
  }
}

export const metaCommands = [
  command({
    name: 'guide',
    group: 'meta',
    scope: 'local',
    readOnly: true,
    mcp: false,
    summary: 'The agent guide: workflow, conventions and the command map.',
    input: z.object({topic: z.string().optional().describe('Show only the section whose heading contains this text')}),
    output: z.object({guide: z.string()}),
    positional: ['topic'],
    examples: [{cli: 'guide'}, {cli: 'guide render'}],
    async run(_env, input) {
      const {guideText} = await import('../guide.ts')
      return {guide: guideText(input.topic)}
    },
  }),
  command({
    name: 'describe',
    group: 'meta',
    scope: 'local',
    readOnly: true,
    mcp: false,
    summary: 'Describe one command (arguments, JSON schemas, examples) or list all commands; --search filters by text.',
    input: z.object({
      command: z.string().optional().describe('Command name, e.g. body.set'),
      search: z.string().optional().describe('Case-insensitive text to match in names and summaries'),
    }),
    output: z.object({commands: z.array(z.any())}),
    positional: ['command'],
    examples: [{cli: 'describe'}, {cli: 'describe body.set'}, {cli: 'describe --search hair'}],
    async run(_env, input) {
      const {commands, commandMap} = await import('../registry.ts')
      if (input.command) {
        const def = commandMap.get(input.command)
        if (!def)
          throw new ExhError(
            'unknown_command',
            `Unknown command "${input.command}".`,
            'List commands with `exh describe`.',
          )
        return {commands: [describeCommand(def)]}
      }
      const needle = input.search?.toLowerCase()
      const list = commands.filter(
        c => !needle || `${c.name} ${c.summary} ${c.description ?? ''}`.toLowerCase().includes(needle),
      )
      return {commands: list.map(c => describeCommand(c, !!needle && list.length <= 3))}
    },
  }),
  command({
    name: 'setup',
    group: 'meta',
    scope: 'local',
    readOnly: false,
    mcp: false,
    summary: 'Download and convert the private character files on this computer (requires --accept-terms), or --check.',
    description: [
      "Uses verified publisher downloads and local converters (packages/setup): ~440 MB from Epic's CDN and",
      'raw.githubusercontent.com, plus a private Python 3.12 environment for conversion. Files stay under ~/.exhuman/assets',
      '(EXH_HOME). Interrupted downloads resume from the verified cache. Progress is printed to stderr.',
      '--optional also installs MediaPipe landmark models, the BodyParts3D skull atlas and the lip relief scan.',
    ].join('\n'),
    input: z.object({
      check: z.boolean().default(false).describe('Only report what is installed; never downloads'),
      acceptTerms: z
        .boolean()
        .default(false)
        .describe('Accept the publisher terms printed by `exh setup` and download'),
      optional: z.boolean().default(false).describe('Also install the optional add-ons'),
    }),
    output: z.object({ready: z.boolean()}).passthrough(),
    examples: [{cli: 'setup --check'}, {cli: 'setup --accept-terms'}],
    async run(_env, input): Promise<any> {
      const setup = await import('../setup.ts')
      if (input.check) return setup.checkSetup()
      if (!input.acceptTerms) {
        throw new ExhError(
          'terms_required',
          'Setup downloads files under publisher terms that you must accept first.',
          'Read the terms printed above (or `exh setup`), then run `exh setup --accept-terms`.',
          {terms: await setup.termsText()},
        )
      }
      const result = await setup.runSetup({
        optional: input.optional,
        progress: line => process.stderr.write(line + '\n'),
      })
      return {ready: result.status.ready, seconds: result.seconds, groups: result.groups, status: result.status}
    },
  }),
  command({
    name: 'doctor',
    group: 'meta',
    scope: 'local',
    readOnly: true,
    mcp: true,
    summary: 'Check Node, assets, Chrome, GPU mode and the daemon; explains how to fix anything missing.',
    input: z.object({}),
    output: z.object({
      ok: z.boolean(),
      ready: z.boolean(),
      checks: z.array(z.object({name: z.string(), ok: z.boolean(), detail: z.string(), fix: z.string().optional()})),
    }),
    examples: [{cli: 'doctor'}],
    async run() {
      const {runDoctor} = await import('../doctor.ts')
      return runDoctor()
    },
  }),
  command({
    name: 'daemon.status',
    group: 'daemon',
    scope: 'daemon',
    readOnly: true,
    summary: 'Daemon pid, uptime, URL, engine (Vite + Chrome) state, GPU renderer and live sessions.',
    input: z.object({
      gpu: z.boolean().default(true).describe('Probe the WebGL renderer (starts Chrome if needed)'),
      setup: z
        .boolean()
        .default(false)
        .describe('Also report whether the character assets are installed (exh setup --check)'),
    }),
    output: z.object({pid: z.number()}).passthrough(),
    examples: [{cli: 'daemon.status'}, {cli: 'daemon.status --setup true'}],
    async run(env, input) {
      return daemonStatus(env.services, input)
    },
  }),
  command({
    name: 'daemon.stop',
    group: 'daemon',
    scope: 'daemon',
    readOnly: false,
    summary: 'Stop the daemon. Sessions are parked on disk and resume on next use.',
    input: z.object({}),
    output: z.object({stopping: z.boolean()}),
    examples: [{cli: 'daemon.stop'}],
    async run(env) {
      setTimeout(() => env.services.shutdown('daemon.stop'), 50)
      return {stopping: true}
    },
  }),
  command({
    name: 'ui',
    group: 'daemon',
    scope: 'local',
    readOnly: true,
    summary: 'Open the web UI for a session in your browser (starts the daemon; builds the UI on first use).',
    description: [
      'The daemon serves the UI at its own address (http://127.0.0.1:5880/). The browser gets a one-time login code',
      'in the URL fragment (never sent to a server), exchanges it for a same-origin session cookie and drops it from',
      'the address bar. The UI edits the same live session as the CLI and MCP: changes from either side show up in the',
      'other immediately. --no-open only prints the URL (the code works once, within 2 minutes).',
    ].join('\n'),
    input: z.object({
      open: z.boolean().default(true).describe('Open the default browser (--no-open to only print the URL)'),
      build: z.boolean().default(true).describe('Build the UI first if it is missing or older than its sources'),
      next: z.boolean().default(false).describe('Open the new web UI (served at /next/) instead of the current one'),
    }),
    output: z.object({url: z.string(), session: z.string().nullable(), opened: z.boolean(), built: z.boolean()}),
    examples: [{cli: 'ui'}, {cli: '--session hero ui'}, {cli: 'ui --no-open'}, {cli: '--session hero ui --next'}],
    async run(env, input) {
      const {openUi} = await import('../ui.ts')
      return openUi({session: env.sessionName, open: input.open, build: input.build, next: input.next})
    },
  }),
  command({
    name: 'daemon.logs',
    group: 'daemon',
    scope: 'local',
    readOnly: true,
    summary: 'Print the tail of the daemon log.',
    input: z.object({lines: z.number().int().min(1).max(5000).default(80)}),
    output: z.object({path: z.string(), lines: z.array(z.string())}),
    positional: ['lines'],
    examples: [{cli: 'daemon.logs 200'}],
    async run(_env, input) {
      const path = paths().daemonLog
      const text = await readFile(path, 'utf8').catch(() => '')
      return {path, lines: text.split('\n').filter(Boolean).slice(-input.lines)}
    },
  }),
]
