import * as Schema from 'effect/Schema'
import {defineCommand} from '../command.ts'
import {withDefault} from '../primitives.ts'
import {SetupOutput} from '../setup.ts'
import {DaemonStatus} from '../daemon.ts'

export const guide = defineCommand({
  name: 'guide',
  group: 'meta',
  scope: 'local',
  runsIn: 'cli',
  readOnly: true,
  mcp: false,
  summary: 'The agent guide: workflow, conventions and the command map.',
  input: Schema.Struct({
    topic: Schema.optionalKey(
      Schema.String.annotate({
        description: 'Show only the section whose heading contains this text',
      }),
    ),
  }),
  output: Schema.Struct({guide: Schema.String}),
  positional: ['topic'],
  examples: [{cli: 'guide'}, {cli: 'guide render'}],
})

export const describe = defineCommand({
  name: 'describe',
  group: 'meta',
  scope: 'local',
  runsIn: 'cli',
  readOnly: true,
  mcp: false,
  summary: 'Describe one command (arguments, JSON schemas, examples) or list all commands; --search filters by text.',
  input: Schema.Struct({
    command: Schema.optionalKey(Schema.String.annotate({description: 'Command name, e.g. body.set'})),
    search: Schema.optionalKey(
      Schema.String.annotate({
        description: 'Case-insensitive text to match in names and summaries',
      }),
    ),
  }),
  output: Schema.Struct({commands: Schema.Array(Schema.Unknown)}),
  positional: ['command'],
  examples: [{cli: 'describe'}, {cli: 'describe body.set'}, {cli: 'describe --search hair'}],
})

export const setup = defineCommand({
  name: 'setup',
  group: 'meta',
  scope: 'local',
  runsIn: 'cli',
  readOnly: false,
  mcp: false,
  summary: 'Download and convert the private character files on this computer (requires --accept-terms), or --check.',
  description: [
    "Uses verified publisher downloads and local converters (packages/setup): ~440 MB from Epic's CDN and",
    'raw.githubusercontent.com, plus a private Python 3.12 environment for conversion. Files stay under ~/.exhuman/assets',
    '(EXH_HOME). Interrupted downloads resume from the verified cache. Progress is printed to stderr.',
    '--optional also installs MediaPipe landmark models, the BodyParts3D skull atlas and the lip relief scan.',
  ].join('\n'),
  input: Schema.Struct({
    check: Schema.Boolean.annotate({
      description: 'Only report what is installed; never downloads',
    }).pipe(withDefault(false)),
    acceptTerms: Schema.Boolean.annotate({
      description: 'Accept the publisher terms printed by `exh setup` and download',
    }).pipe(withDefault(false)),
    optional: Schema.Boolean.annotate({description: 'Also install the optional add-ons'}).pipe(withDefault(false)),
  }),
  output: SetupOutput,
  personOnly: ['acceptTerms'],
  examples: [{cli: 'setup --check'}, {cli: 'setup --accept-terms'}],
})

export const DoctorCheck = Schema.Struct({
  name: Schema.String,
  ok: Schema.Boolean,
  detail: Schema.String,
  fix: Schema.optionalKey(Schema.String),
})

export const doctor = defineCommand({
  name: 'doctor',
  group: 'meta',
  scope: 'local',
  runsIn: 'cli',
  readOnly: true,
  mcp: true,
  summary: 'Check Node, assets, Chrome, GPU mode and the daemon; explains how to fix anything missing.',
  input: Schema.Struct({}),
  output: Schema.Struct({
    ok: Schema.Boolean,
    ready: Schema.Boolean,
    checks: Schema.Array(DoctorCheck),
  }),
  examples: [{cli: 'doctor'}],
})

export const daemonStatus = defineCommand({
  name: 'daemon.status',
  group: 'daemon',
  scope: 'daemon',
  runsIn: 'daemon',
  readOnly: true,
  summary: 'Daemon pid, uptime, URL, engine (Vite + Chrome) state, GPU renderer and live sessions.',
  input: Schema.Struct({
    gpu: Schema.Boolean.annotate({
      description: 'Probe the WebGL renderer (starts Chrome if needed)',
    }).pipe(withDefault(true)),
    setup: Schema.Boolean.annotate({
      description: 'Also report whether the character assets are installed (exh setup --check)',
    }).pipe(withDefault(false)),
  }),
  output: DaemonStatus,
  examples: [{cli: 'daemon.status'}, {cli: 'daemon.status --setup true'}],
})

export const daemonStop = defineCommand({
  name: 'daemon.stop',
  group: 'daemon',
  scope: 'daemon',
  runsIn: 'daemon',
  readOnly: false,
  summary: 'Stop the daemon. Sessions are parked on disk and resume on next use.',
  input: Schema.Struct({}),
  output: Schema.Struct({stopping: Schema.Boolean}),
  examples: [{cli: 'daemon.stop'}],
})

export const ui = defineCommand({
  name: 'ui',
  group: 'daemon',
  scope: 'local',
  runsIn: 'cli',
  readOnly: true,
  summary: 'Open the web UI for a session in your browser (starts the daemon; builds the UI on first use).',
  description: [
    'The daemon serves the UI at its own address (http://127.0.0.1:5880/). The browser gets a one-time login code',
    'in the URL fragment (never sent to a server), exchanges it for a same-origin session cookie and drops it from',
    'the address bar. The UI edits the same live session as the CLI and MCP: changes from either side show up in the',
    'other immediately. --no-open only prints the URL (the code works once, within 2 minutes).',
  ].join('\n'),
  input: Schema.Struct({
    open: Schema.Boolean.annotate({
      description: 'Open the default browser (--no-open to only print the URL)',
    }).pipe(withDefault(true)),
    build: Schema.Boolean.annotate({
      description: 'Build the UI first if it is missing or older than its sources',
    }).pipe(withDefault(true)),
    next: Schema.Boolean.annotate({
      description: 'Open the new web UI (served at /next/) instead of the current one',
    }).pipe(withDefault(false)),
  }),
  output: Schema.Struct({
    url: Schema.String,
    session: Schema.NullOr(Schema.String),
    opened: Schema.Boolean,
    built: Schema.Boolean,
  }),
  examples: [{cli: 'ui'}, {cli: '--session hero ui'}, {cli: 'ui --no-open'}, {cli: '--session hero ui --next'}],
})

export const daemonLogs = defineCommand({
  name: 'daemon.logs',
  group: 'daemon',
  scope: 'local',
  runsIn: 'cli',
  readOnly: true,
  summary: 'Print the tail of the daemon log.',
  input: Schema.Struct({
    lines: Schema.Int.check(Schema.isBetween({minimum: 1, maximum: 5000})).pipe(withDefault(80)),
  }),
  output: Schema.Struct({path: Schema.String, lines: Schema.Array(Schema.String)}),
  positional: ['lines'],
  examples: [{cli: 'daemon.logs 200'}],
})

export const metaCommands = [guide, describe, setup, doctor, daemonStatus, daemonStop, ui, daemonLogs] as const
