import * as Schema from 'effect/Schema'
import {AgentHarness, AgentTalk, Recreation} from '../agents.ts'
import {defineCommand} from '../command.ts'
import {FilePath, withDefault} from '../primitives.ts'
import {EPIC_NOTICE} from './output.ts'

const Thread = Schema.String.check(Schema.isBetweenLength(1, 80)).annotate({
  description: 'A conversation, by its id in agent.list',
})
const model = Schema.optionalKey(
  Schema.String.check(Schema.isMaxLength(120)).annotate({
    description: 'What to run it on, as in agent.models: claude/claude-opus-5-6',
  }),
)
const effort = Schema.optionalKey(
  Schema.String.check(Schema.isMaxLength(40)).annotate({description: 'How hard the model thinks'}),
)
const Started = Schema.Struct({thread: Schema.String, session: Schema.String})

export const agentModels = defineCommand({
  name: 'agent.models',
  group: 'agent',
  scope: 'daemon',
  runsIn: 'daemon',
  readOnly: true,
  summary: 'The coding agents of this computer that can work in exhuman, and their models.',
  input: Schema.Struct({
    refresh: Schema.Boolean.annotate({description: 'Ask them again, after a sign-in'}).pipe(withDefault(false)),
  }),
  output: Schema.Struct({
    harnesses: Schema.Array(AgentHarness),
    model: Schema.NullOr(Schema.String).annotate({description: 'What runs when none is named'}),
  }),
  examples: [{cli: 'agent.models'}],
})

export const agentSend = defineCommand({
  name: 'agent.send',
  group: 'agent',
  scope: 'daemon',
  runsIn: 'daemon',
  readOnly: false,
  summary: 'Tell an agent what to do with the character. It works in the background, on the plan of your coding agent.',
  description: [
    'It runs Claude Code or Codex as installed and signed in here, with the tools of exhuman and nothing else.',
    'A message to a conversation that is at work reaches the agent at once. Read the answer with agent.read.',
  ].join('\n'),
  input: Schema.Struct({
    text: Schema.String.check(Schema.isBetweenLength(1, 20_000)).annotate({description: 'What you want'}),
    pictures: Schema.optionalKey(
      Schema.Array(FilePath)
        .check(Schema.isMaxLength(8))
        .annotate({description: 'Pictures for it to look at: PNG, JPEG or WebP, up to 3.5 MB each'}),
    ),
    thread: Schema.optionalKey(Thread),
    model,
    effort,
  }),
  output: Started,
  positional: ['text'],
  examples: [
    {cli: "--session hero agent.send 'Make her look ten years older'"},
    {cli: "--session hero agent.send 'Give him this jacket' --pictures jacket.jpg"},
  ],
})

export const agentList = defineCommand({
  name: 'agent.list',
  group: 'agent',
  scope: 'daemon',
  runsIn: 'daemon',
  readOnly: true,
  summary: 'Conversations with agents about the character, newest first.',
  input: Schema.Struct({
    all: Schema.Boolean.annotate({description: 'Those of every session'}).pipe(withDefault(false)),
  }),
  output: Schema.Struct({talks: Schema.Array(AgentTalk)}),
  examples: [{cli: '--session hero agent.list'}],
})

export const agentRead = defineCommand({
  name: 'agent.read',
  group: 'agent',
  scope: 'daemon',
  runsIn: 'daemon',
  readOnly: true,
  summary: 'What was said in a conversation, and whether the agent is still at work.',
  input: Schema.Struct({
    thread: Thread,
    wait: Schema.Boolean.annotate({description: 'Answer once the agent is done or asks something'}).pipe(
      withDefault(false),
    ),
  }),
  output: Schema.Struct({
    ...AgentTalk.fields,
    messages: Schema.Array(Schema.Struct({by: Schema.Literals(['person', 'agent']), text: Schema.String})),
    problem: Schema.optionalKey(Schema.String),
  }),
  positional: ['thread'],
  examples: [{cli: 'agent.read thr_1 --wait'}],
})

export const agentStop = defineCommand({
  name: 'agent.stop',
  group: 'agent',
  scope: 'daemon',
  runsIn: 'daemon',
  readOnly: false,
  summary: 'Stop the agent of a conversation, or a recreation. What it changed so far stays, and can be undone.',
  input: Schema.Struct({thread: Thread}),
  output: Schema.Struct({stopped: Schema.Boolean}),
  positional: ['thread'],
  examples: [{cli: 'agent.stop thr_1'}],
})

export const agentForget = defineCommand({
  name: 'agent.forget',
  group: 'agent',
  scope: 'daemon',
  runsIn: 'daemon',
  readOnly: false,
  summary: 'Delete a conversation. The character stays as it is.',
  input: Schema.Struct({thread: Thread}),
  output: Schema.Struct({forgotten: Schema.Boolean}),
  positional: ['thread'],
  examples: [{cli: 'agent.forget thr_1'}],
})

export const recreate = defineCommand({
  name: 'recreate',
  group: 'agent',
  scope: 'daemon',
  runsIn: 'daemon',
  readOnly: false,
  summary: 'Recreate an adult from pictures: agents make figure, face, hair and outfit, and a critic judges each.',
  description: [
    'One agent of yours studies the pictures and makes the person part by part. After each part another agent, which',
    'did not make it, compares it with the pictures and scores the likeness; the part is reworked until it passes or its',
    'rounds are used up, and the best attempt is kept. At the end the project and a contact sheet are saved.',
    'It runs in the background on the plan of your coding agent and goes on after a restart. Watch it in `exh ui`.',
    'If you are an agent yourself, `match` and your own eyes do the same in your own conversation.',
  ].join('\n'),
  input: Schema.Struct({
    pictures: Schema.Array(FilePath).check(Schema.isBetweenLength(1, 8)).annotate({
      description: 'A portrait and the whole person; more sides help. PNG, JPEG or WebP, up to 3.5 MB each',
    }),
    notes: Schema.String.check(Schema.isMaxLength(8000))
      .annotate({description: 'What to keep or change: "the coat from the second picture"'})
      .pipe(withDefault('')),
    height: Schema.optionalKey(
      Schema.Finite.check(Schema.isBetween({minimum: 135, maximum: 220})).annotate({description: 'Known height in cm'}),
    ),
    rounds: Schema.Int.check(Schema.isBetween({minimum: 1, maximum: 6}))
      .annotate({description: 'Attempts at each part, at most'})
      .pipe(withDefault(3)),
    ask: Schema.Boolean.annotate({description: 'Wait for your approval after each part'}).pipe(withDefault(false)),
    model,
    effort,
  }),
  output: Started,
  positional: ['pictures'],
  notices: [EPIC_NOTICE],
  examples: [
    {cli: '--session hero recreate portrait.jpg,front.jpg,side.jpg'},
    {cli: "--session hero recreate portrait.jpg --height 172 --notes 'no glasses' --ask"},
  ],
})

export const recreateStatus = defineCommand({
  name: 'recreate.status',
  group: 'agent',
  scope: 'daemon',
  runsIn: 'daemon',
  readOnly: true,
  summary: 'How far a recreation is: each part with its attempts, scores and comparison pictures.',
  input: Schema.Struct({thread: Schema.optionalKey(Thread)}),
  output: Recreation,
  positional: ['thread'],
  examples: [{cli: '--session hero recreate.status', note: 'the newest one of the session'}],
})

export const recreateAnswer = defineCommand({
  name: 'recreate.answer',
  group: 'agent',
  scope: 'daemon',
  runsIn: 'daemon',
  readOnly: false,
  summary: 'Approve the part that waits for you, or say what to change.',
  input: Schema.Struct({
    thread: Schema.optionalKey(Thread),
    change: Schema.optionalKey(
      Schema.String.check(Schema.isBetweenLength(1, 8000)).annotate({description: 'Left out: it is good, go on'}),
    ),
  }),
  output: Schema.Struct({approved: Schema.Boolean}),
  examples: [{cli: '--session hero recreate.answer'}, {cli: "--session hero recreate.answer --change 'wider jaw'"}],
})

export const agentCommands = [
  recreate,
  recreateStatus,
  recreateAnswer,
  agentSend,
  agentRead,
  agentList,
  agentStop,
  agentForget,
  agentModels,
] as const
