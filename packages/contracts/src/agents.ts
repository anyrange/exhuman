// The coding agents that work inside exhuman, over Nest: who can run, the conversations, and how far the
// recreation of a person from pictures is.
import {ThreadTimeline} from '@anyrange/nest/schemas'
import * as Schema from 'effect/Schema'
import {NamedView} from './primitives.ts'

/** The agent a person talks to, which also makes each part of a recreation. */
export const ARTIST = 'artist'
/** The job that recreates a person: `recreationOf` reads its steps. */
export const RECREATE = 'recreate'

export const AgentModel = Schema.Struct({
  id: Schema.String.annotate({description: 'As `harness/model`'}),
  name: Schema.String,
  efforts: Schema.Array(Schema.Struct({id: Schema.String, label: Schema.String})),
  effort: Schema.optionalKey(Schema.String.annotate({description: 'What it runs at when none is chosen'})),
})
export type AgentModel = typeof AgentModel.Type

/** A coding agent of this machine: Claude Code, Codex, ... */
export const AgentHarness = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  ready: Schema.Boolean,
  problem: Schema.optionalKey(Schema.String.annotate({description: 'Why it cannot run'})),
  models: Schema.Array(AgentModel),
})
export type AgentHarness = typeof AgentHarness.Type

/** A conversation about one character. */
export const AgentTalk = Schema.Struct({
  thread: Schema.String,
  session: Schema.String,
  kind: Schema.Literals(['chat', 'recreate']),
  title: Schema.String,
  updatedAt: Schema.String,
  running: Schema.Boolean,
  waiting: Schema.Boolean.annotate({description: 'It waits for an answer of the person'}),
})
export type AgentTalk = typeof AgentTalk.Type

/** The parts of a recreation, in the order they are made. */
export const RECREATE_STAGES = ['figure', 'face', 'hair', 'outfit', 'finish'] as const
export const RecreateStageId = Schema.Literals(RECREATE_STAGES)
export type RecreateStageId = typeof RecreateStageId.Type

const Area = Schema.Tuple([Schema.Finite, Schema.Finite, Schema.Finite, Schema.Finite])

/** What the first look at the pictures finds. The later steps are given it. */
export const Study = Schema.Struct({
  adult: Schema.Boolean.annotate({description: 'false when the person is or looks under 18'}),
  summary: Schema.String.annotate({description: 'The person in one sentence'}),
  figures: Schema.Array(
    Schema.Struct({
      picture: Schema.Int.annotate({description: 'Which picture, from 1'}),
      view: NamedView.annotate({
        description: 'front, left, right, back or three-quarter for a whole person; face, face-left, ... for a head',
      }),
      area: Schema.optionalKey(
        Area.annotate({description: 'Where in the picture, as fractions: left,top,width,height. Leave out for all'}),
      ),
    }),
  ).annotate({description: 'Every useful view of the person, the clearest first'}),
  figure: Schema.String.annotate({description: 'Build, proportions, posture, apparent height'}),
  face: Schema.String.annotate({description: 'What makes this face this person: each feature, age, skin, marks'}),
  hair: Schema.String.annotate({description: 'Length, cut, parting, texture, colour; brows, lashes and beard too'}),
  outfit: Schema.String.annotate({description: 'Every garment, shoe and accessory: cut, fabric, colour, fit'}),
  unknown: Schema.String.annotate({description: 'What the pictures do not show'}),
})
export type Study = typeof Study.Type

/** What the critic, who did not make it, says of one attempt. */
export const Ruling = Schema.Struct({
  score: Schema.Int.check(Schema.isBetween({minimum: 0, maximum: 10})).annotate({
    description: '10: a friend would take it for this person. 8: clearly them. 5: the same type. 2: someone else',
  }),
  verdict: Schema.String.annotate({description: 'One sentence for the person who asked'}),
  faults: Schema.Array(
    Schema.Struct({
      what: Schema.String.annotate({description: 'What differs, and where: "the jaw is 10% too wide at the corners"'}),
      change: Schema.String.annotate({description: 'What to do about it, as a direction and a size'}),
    }),
  ).annotate({description: 'At most five, the one that hurts the likeness most first'}),
})
export type Ruling = typeof Ruling.Type

/** One attempt at a stage: what it looks like, and what the critic says. */
export const RecreateAttempt = Schema.Struct({
  number: Schema.Int,
  pictures: Schema.Array(Schema.String).annotate({description: 'Comparison pictures, as paths'}),
  ruling: Schema.optionalKey(Ruling),
})
export type RecreateAttempt = typeof RecreateAttempt.Type

export const RecreateStage = Schema.Struct({
  id: RecreateStageId,
  state: Schema.Literals(['waiting', 'making', 'judging', 'asking', 'done', 'stopped']),
  attempts: Schema.Array(RecreateAttempt),
  kept: Schema.optionalKey(Schema.Int.annotate({description: 'The attempt that was kept'})),
})
export type RecreateStage = typeof RecreateStage.Type

/** What a recreation was asked for. The pictures are the daemon's own copies. */
export const RecreateGiven = Schema.Struct({
  pictures: Schema.Array(Schema.String),
  notes: Schema.String,
  height: Schema.optionalKey(Schema.Finite),
  rounds: Schema.Int,
  ask: Schema.Boolean,
  model: Schema.String,
  effort: Schema.optionalKey(Schema.String),
})
export type RecreateGiven = typeof RecreateGiven.Type

export const Recreation = Schema.Struct({
  thread: Schema.String,
  state: Schema.Literals(['studying', 'working', 'asking', 'done', 'failed', 'stopped']),
  problem: Schema.optionalKey(Schema.String),
  input: Schema.optionalKey(RecreateGiven.annotate({description: 'What it was asked for: recreate takes it again'})),
  study: Schema.optionalKey(Study),
  maker: Schema.optionalKey(Schema.String.annotate({description: 'The thread of the agent that makes it'})),
  now: Schema.optionalKey(Schema.String.annotate({description: 'The thread of the agent that is at work'})),
  stages: Schema.Array(RecreateStage),
  question: Schema.optionalKey(
    Schema.Struct({id: Schema.String, stage: RecreateStageId}).annotate({
      description: 'It waits for `recreate.answer`',
    }),
  ),
  project: Schema.optionalKey(Schema.String.annotate({description: 'The saved .exhuman project'})),
  sheet: Schema.optionalKey(Schema.String.annotate({description: 'The final contact sheet'})),
})
export type Recreation = typeof Recreation.Type

const decode = <S extends Schema.Codec<unknown, unknown>>(schema: S) => {
  const read = Schema.decodeUnknownOption(schema)
  return (value: unknown): S['Type'] | undefined => {
    const found = read(value)
    return found._tag === 'Some' ? found.value : undefined
  }
}
const Shown = Schema.Struct({pictures: Schema.Array(Schema.String)})
const AgentStep = Schema.Struct({thread: Schema.String, output: Schema.optionalKey(Schema.Unknown)})
const Finished = Schema.Struct({project: Schema.String, sheet: Schema.String})
const Question = Schema.Struct({id: Schema.String})
const read = {
  agent: decode(AgentStep),
  finished: decode(Finished),
  kept: decode(Schema.Struct({kept: Schema.Int})),
  question: decode(Question),
  ruling: decode(Ruling),
  shown: decode(Shown),
  study: decode(Study),
}

/** The name of a step of the job: `face-judge-2`. */
export const stepName = (stage: RecreateStageId, part: 'make' | 'show' | 'judge' | 'keep' | 'ask', number: number) =>
  `${stage}-${part}-${number}`

const STEP = new RegExp(`^(${RECREATE_STAGES.join('|')})-(make|show|judge|keep|ask)-(\\d+)$`)
const partsOf = (name: string) => {
  const [, stage, part, number] = STEP.exec(name) ?? []
  return stage === undefined ? undefined : {stage: stage as RecreateStageId, part, number: Number(number)}
}

interface Progress {
  state: RecreateStage['state']
  kept?: number
  readonly attempts: Map<number, {pictures: ReadonlyArray<string>; ruling?: Ruling}>
}

/** How far a recreation is, from the timeline of its job. */
export function recreationOf(timeline: ThreadTimeline): Recreation {
  const run = timeline.runs.at(-1)
  const stages = new Map<RecreateStageId, Progress>()
  const stageOf = (id: RecreateStageId) => {
    const known: Progress = stages.get(id) ?? {state: 'waiting', attempts: new Map()}
    stages.set(id, known)
    return known
  }
  let study: Study | undefined
  let maker: string | undefined
  let finished: typeof Finished.Type | undefined
  let question: Recreation['question']

  for (const item of run?.items ?? []) {
    if (item.kind === 'request') {
      const at = partsOf(read.question(item.request.payload)?.id ?? '')
      if (at === undefined || item.request.status !== 'open') continue
      stageOf(at.stage).state = 'asking'
      question = {id: item.request.id, stage: at.stage}
      continue
    }
    if (item.kind !== 'step') continue
    const {name, status, value} = item.step
    if (name === 'study') study = read.study(read.agent(value)?.output)
    if (name === 'save') finished = read.finished(value)
    const at = partsOf(name)
    if (at === undefined) continue
    const stage = stageOf(at.stage)
    const attempt = stage.attempts.get(at.number) ?? {pictures: []}
    switch (at.part) {
      case 'make':
        stage.state = 'making'
        maker = read.agent(value)?.thread ?? maker
        break
      case 'show':
        stage.state = 'judging'
        stage.attempts.set(at.number, {...attempt, pictures: read.shown(value)?.pictures ?? []})
        break
      case 'judge': {
        const ruling = read.ruling(read.agent(value)?.output)
        stage.attempts.set(at.number, ruling === undefined ? attempt : {...attempt, ruling})
        break
      }
      case 'keep':
        if (status !== 'completed') break
        stage.state = 'done'
        stage.kept = read.kept(value)?.kept ?? at.number
        break
    }
  }

  const ended = run?.state === 'failed' || run?.state === 'cancelled' || run?.state === 'interrupted'
  const state: Recreation['state'] =
    run?.state === 'succeeded'
      ? 'done'
      : run?.state === 'failed'
        ? 'failed'
        : ended
          ? 'stopped'
          : question !== undefined
            ? 'asking'
            : stages.size === 0
              ? 'studying'
              : 'working'
  const lastFailed = run?.items.findLast(item => item.kind === 'step' && item.step.error !== undefined)
  const problem = state === 'failed' && lastFailed?.kind === 'step' ? lastFailed.step.error : undefined
  return {
    thread: timeline.thread,
    state,
    ...(problem === undefined ? {} : {problem}),
    ...(study === undefined ? {} : {study}),
    ...(maker === undefined ? {} : {maker}),
    stages: RECREATE_STAGES.map(id => {
      const stage = stages.get(id)
      const open = stage !== undefined && stage.state !== 'done'
      return {
        id,
        state: stage === undefined ? 'waiting' : ended && open ? 'stopped' : stage.state,
        attempts: [...(stage?.attempts ?? [])].map(([number, attempt]) => ({number, ...attempt})),
        ...(stage?.kept === undefined ? {} : {kept: stage.kept}),
      }
    }),
    ...(question === undefined || ended ? {} : {question}),
    ...finished,
  }
}
