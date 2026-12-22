import * as Schema from 'effect/Schema'
import {defineCommand} from '../command.ts'
import {DiffEntry, FilePath, Revision, SessionName, SnapshotName, StateHash, withDefault} from '../primitives.ts'
import {Preset, SessionInfo} from '../session.ts'

const HistoryRow = Schema.Struct({
  revision: Revision,
  command: Schema.String,
  client: Schema.NullOr(Schema.String).annotate({description: 'Who made it; `agent.NAME` for a named agent'}),
  reverts: Schema.optionalKey(Revision).annotate({
    description: 'The step that a named agent took back or brought back',
  }),
  input: Schema.Unknown,
  changed: Schema.Array(Schema.String),
  at: Schema.String,
})

const StepsInput = Schema.Struct({
  steps: Schema.Int.check(Schema.isBetween({minimum: 1, maximum: 200})).pipe(withDefault(1)),
})

const UndoneStep = Schema.Struct({revision: Revision, command: Schema.String})

export const sessionOpen = defineCommand({
  name: 'session.open',
  group: 'session',
  scope: 'daemon',
  runsIn: 'daemon',
  readOnly: false,
  mcp: true,
  batchable: false,
  summary: 'Open a session: a new character from a preset, a .exhuman project file, or resume a parked one.',
  description: [
    'Starts (or reuses) the warm daemon, loads the editor in a headless browser page and waits until the character is ready.',
    'With only a name, an existing parked or crashed session resumes from its last journaled state.',
    'Presets: "asian" (Petite, the starter body with its outfit) and "neutral" (the unmodified MetaHuman solver body).',
    'Use --path to open a project saved with session.save (.exhuman) or by Humanoit (.humanoit/.ultrahuman/.forma).',
  ].join('\n'),
  input: Schema.Struct({
    name: Schema.optionalKey(
      SessionName.annotate({
        description: 'Session name (default: --session / EXH_SESSION / "default")',
      }),
    ),
    preset: Schema.optionalKey(
      Preset.annotate({description: 'Starting body for a new session (default asian = Petite)'}),
    ),
    path: Schema.optionalKey(FilePath.annotate({description: 'Open this project file instead of a preset'})),
    replace: Schema.Boolean.annotate({
      description: 'Discard an existing session with this name',
    }).pipe(withDefault(false)),
  }),
  output: Schema.StructWithRest(
    Schema.Struct({
      ...SessionInfo.schema.fields,
      recovered: Schema.Boolean,
      openMs: Schema.Finite,
    }),
    [Schema.Record(Schema.String, Schema.Unknown)],
  ),
  positional: ['name'],
  examples: [
    {cli: 'session.open --name hero', input: {name: 'hero'}},
    {cli: 'session.open --name hero --preset neutral --replace true'},
    {cli: 'session.open --name hero2 --path ./hero.exhuman'},
  ],
})

export const sessionList = defineCommand({
  name: 'session.list',
  group: 'session',
  scope: 'daemon',
  runsIn: 'daemon',
  readOnly: true,
  mcp: true,
  summary: 'List live and parked sessions.',
  input: Schema.Struct({}),
  output: Schema.Struct({sessions: Schema.Array(SessionInfo)}),
  examples: [{cli: 'session.list'}],
})

export const sessionInfo = defineCommand({
  name: 'session.info',
  group: 'session',
  scope: 'session',
  runsIn: 'daemon',
  readOnly: true,
  summary: 'Status, revision, undo/redo depth, snapshots and the character name of the current session.',
  input: Schema.Struct({}),
  output: Schema.StructWithRest(
    Schema.Struct({
      ...SessionInfo.schema.fields,
      engine: Schema.optionalKey(Schema.NullOr(Schema.Struct({gpuMode: Schema.String, url: Schema.String}))),
    }),
    [Schema.Record(Schema.String, Schema.Unknown)],
  ),
  examples: [{cli: '--session hero session.info'}],
})

export const sessionClose = defineCommand({
  name: 'session.close',
  group: 'session',
  scope: 'daemon',
  runsIn: 'daemon',
  readOnly: false,
  batchable: false,
  summary: 'Close a session. Its journal stays parked on disk unless --forget true.',
  input: Schema.Struct({
    name: Schema.optionalKey(SessionName.annotate({description: 'Session to close (default: the selected session)'})),
    forget: Schema.Boolean.annotate({
      description: 'Also delete its journal, snapshots and parked state',
    }).pipe(withDefault(false)),
  }),
  output: Schema.Struct({closed: Schema.Boolean, forgotten: Schema.Boolean}),
  positional: ['name'],
  examples: [{cli: 'session.close hero'}, {cli: 'session.close hero --forget true'}],
})

export const sessionReset = defineCommand({
  name: 'session.reset',
  group: 'session',
  scope: 'session',
  runsIn: 'daemon',
  readOnly: false,
  summary: 'Replace the character with a fresh preset (undoable).',
  input: Schema.Struct({
    preset: Schema.optionalKey(Preset.annotate({description: 'Preset (default: the session preset)'})),
  }),
  output: Schema.Struct({preset: Schema.String}),
  examples: [{cli: '--session hero session.reset --preset neutral'}],
})

export const sessionSave = defineCommand({
  name: 'session.save',
  group: 'session',
  scope: 'session',
  runsIn: 'daemon',
  readOnly: true,
  mcp: true,
  summary: 'Write the character as a .exhuman project file (a ZIP).',
  description:
    'The file contains project.json plus any attached assets. Creates the folder and replaces a file that is there. Reopen with `session.open --path`.',
  input: Schema.Struct({path: FilePath.annotate({description: 'Destination .exhuman file'})}),
  output: Schema.Struct({
    path: Schema.String,
    bytes: Schema.Int,
    stateHash: StateHash,
    replaced: Schema.Boolean.annotate({description: 'There was a file at this path'}),
  }),
  positional: ['path'],
  examples: [{cli: '--session hero session.save ./hero.exhuman'}],
})

export const undo = defineCommand({
  name: 'undo',
  group: 'history',
  scope: 'session',
  runsIn: 'daemon',
  readOnly: false,
  journal: false,
  mcp: true,
  batchable: false,
  summary: 'Undo the last N journaled commands (a batch counts as one).',
  description:
    'With an agent name (`--as NAME` or EXH_AGENT) it takes back only the steps of that agent and keeps what others changed since, as a new journal step.',
  input: StepsInput,
  output: Schema.Struct({
    undone: Schema.Array(UndoneStep),
    revision: Revision,
    stateHash: StateHash,
  }),
  positional: ['steps'],
  examples: [{cli: '--session hero undo'}, {cli: '--session hero undo 3'}, {cli: '--session hero --as face undo'}],
})

export const redo = defineCommand({
  name: 'redo',
  group: 'history',
  scope: 'session',
  runsIn: 'daemon',
  readOnly: false,
  journal: false,
  mcp: true,
  batchable: false,
  summary: 'Redo the last N undone commands.',
  description: 'With an agent name (`--as NAME` or EXH_AGENT) it brings back only what that agent undid.',
  input: StepsInput,
  output: Schema.Struct({
    redone: Schema.Array(UndoneStep),
    revision: Revision,
    stateHash: StateHash,
  }),
  positional: ['steps'],
  examples: [{cli: '--session hero redo'}],
})

export const history = defineCommand({
  name: 'history',
  group: 'history',
  scope: 'session',
  runsIn: 'daemon',
  readOnly: true,
  summary: 'The journal: undoable and redoable steps with the state paths each one changed.',
  input: Schema.Struct({
    limit: Schema.Int.check(Schema.isBetween({minimum: 1, maximum: 200})).pipe(withDefault(20)),
  }),
  output: Schema.Struct({
    revision: Revision,
    undo: Schema.Array(HistoryRow),
    redo: Schema.Array(HistoryRow),
  }),
  examples: [{cli: '--session hero history'}],
})

export const snapshotCreate = defineCommand({
  name: 'snapshot.create',
  group: 'snapshot',
  scope: 'session',
  runsIn: 'daemon',
  readOnly: true,
  mcp: true,
  batchable: false,
  summary: 'Store the exact current state under a name (kept with the session on disk).',
  input: Schema.Struct({
    name: SnapshotName.annotate({description: 'Snapshot name'}),
    note: Schema.optionalKey(Schema.String.check(Schema.isMaxLength(200))),
  }),
  output: Schema.Struct({name: Schema.String, revision: Revision, stateHash: StateHash}),
  positional: ['name'],
  examples: [{cli: '--session hero snapshot.create before-hair'}],
})

export const snapshotList = defineCommand({
  name: 'snapshot.list',
  group: 'snapshot',
  scope: 'session',
  runsIn: 'daemon',
  readOnly: true,
  summary: 'List snapshots of the current session.',
  input: Schema.Struct({}),
  output: Schema.Struct({
    snapshots: Schema.Array(
      Schema.Struct({
        name: Schema.String,
        revision: Revision,
        stateHash: StateHash,
        at: Schema.String,
        note: Schema.optionalKey(Schema.String),
      }),
    ),
  }),
  examples: [{cli: '--session hero snapshot.list'}],
})

export const snapshotRestore = defineCommand({
  name: 'snapshot.restore',
  group: 'snapshot',
  scope: 'session',
  runsIn: 'daemon',
  readOnly: false,
  mcp: true,
  batchable: false,
  summary: 'Restore a snapshot exactly (journaled, so it can be undone).',
  input: Schema.Struct({name: SnapshotName}),
  output: Schema.Struct({name: Schema.String, stateHash: StateHash, exact: Schema.Boolean}),
  positional: ['name'],
  examples: [{cli: '--session hero snapshot.restore before-hair'}],
})

export const snapshotDelete = defineCommand({
  name: 'snapshot.delete',
  group: 'snapshot',
  scope: 'session',
  runsIn: 'daemon',
  readOnly: true,
  summary: 'Delete a snapshot.',
  input: Schema.Struct({name: SnapshotName}),
  output: Schema.Struct({deleted: Schema.Boolean}),
  positional: ['name'],
  examples: [{cli: '--session hero snapshot.delete before-hair'}],
})

export const snapshotDiff = defineCommand({
  name: 'snapshot.diff',
  group: 'snapshot',
  scope: 'session',
  runsIn: 'daemon',
  readOnly: true,
  summary: 'Compare the current state with a snapshot (value-level diff).',
  input: Schema.Struct({
    name: SnapshotName,
    limit: Schema.Int.check(Schema.isBetween({minimum: 1, maximum: 500})).pipe(withDefault(60)),
  }),
  output: Schema.Struct({equal: Schema.Boolean, diff: Schema.Array(DiffEntry)}),
  positional: ['name'],
  examples: [{cli: '--session hero snapshot.diff before-hair'}],
})

export const BatchStep = Schema.Struct({
  command: Schema.String,
  input: Schema.Record(Schema.String, Schema.Unknown).pipe(withDefault({})),
})

export const run = defineCommand({
  name: 'run',
  group: 'batch',
  scope: 'session',
  runsIn: 'daemon',
  readOnly: false,
  mcp: true,
  batchable: false,
  summary: 'Run a list of commands in one session as one atomic journal step (all roll back if one fails).',
  description:
    'Input is {"commands":[{"command":"body.set","input":{...}}, ...]}. From the CLI: `exh run file.json` or `exh run -` (stdin) with a JSON array of {command,input}. Session lifecycle, history and snapshot commands are not allowed inside a batch.',
  input: Schema.Struct({
    commands: Schema.Array(BatchStep).check(Schema.isBetweenLength(1, 200)),
  }),
  output: Schema.Struct({
    results: Schema.Array(Schema.Struct({command: Schema.String, result: Schema.Unknown})),
  }),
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
})

export const sessionCommands = [
  sessionOpen,
  sessionList,
  sessionInfo,
  sessionClose,
  sessionReset,
  sessionSave,
  undo,
  redo,
  history,
  snapshotCreate,
  snapshotList,
  snapshotRestore,
  snapshotDelete,
  snapshotDiff,
  run,
] as const
