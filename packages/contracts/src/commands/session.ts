import * as Schema from 'effect/Schema'
import {defineCommand} from '../command.ts'
import {DiffEntry, FilePath, Revision, SessionName, SnapshotName, StateHash, withDefault} from '../primitives.ts'
import {Preset, SessionInfo} from '../session.ts'
import {EPIC_NOTICE} from './output.ts'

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

/** What `run` writes after the script or the steps, in the same call. */
const runOutputs = {
  views: Schema.optionalKey(
    Schema.Array(Schema.String)
      .check(Schema.isBetweenLength(1, 16))
      .annotate({description: 'Render these named views into one sheet, e.g. front,three-quarter,back,face'}),
  ),
  size: Schema.optionalKey(
    Schema.Int.check(Schema.isBetween({minimum: 128, maximum: 2048})).annotate({
      description: 'Height of each view in the sheet, in pixels (default 768)',
    }),
  ),
  out: Schema.optionalKey(FilePath.annotate({description: 'Folder for the sheet, or its .png path'})),
  save: Schema.optionalKey(FilePath.annotate({description: 'Save the project to this .exhuman file'})),
  glb: Schema.optionalKey(FilePath.annotate({description: 'Export the rigged model to this .glb file'})),
  game: Schema.optionalKey(
    FilePath.annotate({description: 'Export the game model to this .glb file (options: exh.export in the script)'}),
  ),
  qa: Schema.optionalKey(Schema.Boolean.annotate({description: 'Check the character and add the findings'})),
}

const WrittenFile = Schema.Struct({path: Schema.String, bytes: Schema.optionalKey(Schema.Int)})

export const run = defineCommand({
  name: 'run',
  group: 'batch',
  scope: 'session',
  runsIn: 'daemon',
  readOnly: false,
  mcp: true,
  batchable: false,
  summary: 'Run a JavaScript file (or a list of commands) as one atomic undo step, and render, check, save and export.',
  description: [
    'A script declares the character, `character({body: {waist: 64}, hair: {style: "lob"}, outfit: ["plainTee", "trousers"]})`,',
    'and calls any command as a function: `face.set({noseLength: 10})`, `render("face")`, `const m = await body.measure()`.',
    'Commands run in order, also without await. `args` holds --args, `log(...)` adds lines to the answer.',
    'An error stops the script and puts everything back. A session that does not exist is opened first.',
    'The script has no files, network, process or timers, and 5 seconds of its own time (commands do not count).',
    'Steps instead of a script: {"commands":[{"command":"body.set","input":{...}}, ...]}, or `exh run steps.json` with that array.',
    'Session lifecycle, history and snapshot commands are not allowed inside.',
  ].join('\n'),
  input: Schema.Struct({
    file: Schema.optionalKey(
      FilePath.annotate({description: 'The script; the CLI also takes steps as .json, and - for stdin'}),
    ),
    script: Schema.optionalKey(Schema.String.annotate({description: 'JavaScript source, instead of a file'})),
    commands: Schema.optionalKey(
      Schema.Array(BatchStep)
        .check(Schema.isBetweenLength(1, 200))
        .annotate({description: 'Steps, instead of a script'}),
    ),
    args: Schema.optionalKey(Schema.Unknown.annotate({description: 'JSON the script reads as `args`'})),
    preset: Schema.optionalKey(
      Preset.annotate({description: 'Starting body when the session is new or --fresh (default asian = Petite)'}),
    ),
    fresh: Schema.optionalKey(Schema.Boolean.annotate({description: 'Start over from the preset first (undoable)'})),
    ...runOutputs,
  }),
  output: Schema.Struct({
    results: Schema.optionalKey(
      Schema.Array(Schema.Struct({command: Schema.String, result: Schema.Unknown})).annotate({
        description: 'With `commands`: the answer of each step',
      }),
    ),
    session: Schema.optionalKey(Schema.String),
    opened: Schema.optionalKey(Schema.Boolean).annotate({description: 'The session is new'}),
    changes: Schema.optionalKey(
      Schema.Array(Schema.String).annotate({description: 'With a script: what it changed, e.g. "body.waist: 70 → 64"'}),
    ),
    notes: Schema.optionalKey(Schema.Array(Schema.String)),
    log: Schema.optionalKey(Schema.Array(Schema.String)),
    sheet: Schema.optionalKey(
      Schema.Struct({
        path: Schema.String,
        width: Schema.Int,
        height: Schema.Int,
        views: Schema.Array(Schema.String),
      }),
    ),
    files: Schema.optionalKey(Schema.Array(WrittenFile)),
    qa: Schema.optionalKey(Schema.Unknown),
    notice: Schema.optionalKey(Schema.String),
  }),
  positional: ['file'],
  notices: [EPIC_NOTICE],
  examples: [
    {cli: '--session hero run character.js --views front,back,face'},
    {
      cli: `--session hero run character.js --args '{"waist":70}' --save hero.exhuman --glb hero.glb --qa`,
      input: {
        script: 'character({body: {waist: args.waist}})',
        args: {waist: 70},
        views: ['front', 'face'],
      },
    },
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
