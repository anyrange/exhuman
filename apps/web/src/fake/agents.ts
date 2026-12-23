// The agents of the fake daemon: scripted ones that think, use tools, edit the synthetic figure and
// recreate a person over some seconds. They write the events that Nest writes, so the page folds the real
// thing. Words in a message choose what happens: "fail", "limit", "sign in"; "child" in the notes of a
// recreation is refused.
import {applyEvent} from '@anyrange/nest/schemas'
import {
  ARTIST,
  FeatureUnavailable,
  InvalidInput,
  InvokeRequest,
  NotFound,
  RECREATE,
  RECREATE_STAGES,
  recreationOf,
  type RecreateGiven,
  stepName,
  type AgentHarness,
  type AgentTalk,
  type CommandError,
  type CommandInputDecoded,
  type DaemonEvent,
  type EncodedImage,
  type InvokeResult,
  type RecreateStageId,
} from '@exhuman/contracts'
import * as Clock from 'effect/Clock'
import * as Deferred from 'effect/Deferred'
import * as Duration from 'effect/Duration'
import * as Effect from 'effect/Effect'
import * as Fiber from 'effect/Fiber'
import * as PubSub from 'effect/PubSub'
import * as Schema from 'effect/Schema'
import type * as Scope from 'effect/Scope'
import * as Stream from 'effect/Stream'
import type {Timeline, WatchPart} from '~/components/agent/conversation'
import {besides} from './agentPictures'
import {MOVES, RULINGS, STUDY} from './agentScript'

export interface Host {
  readonly invoke: (request: InvokeRequest) => Effect.Effect<InvokeResult, CommandError>
  readonly publish: (event: DaemonEvent) => Effect.Effect<void>
  readonly render: (session: string, view: string) => Effect.Effect<EncodedImage, CommandError>
  readonly files: Map<string, Uint8Array>
  readonly scope: Scope.Scope
  /** One beat of the script: a step takes a few. */
  readonly pace: Duration.Input
}

interface Talk {
  readonly thread: string
  readonly session: string
  readonly agent: string
  /** Started by a recreation, and read through it. */
  readonly hidden: boolean
  timeline: Timeline
  updatedAt: string
  fiber: Fiber.Fiber<unknown, unknown> | undefined
  /** What the person said while it worked. */
  readonly said: Array<string>
  /** What a recreation was asked for. */
  input?: RecreateGiven
  /** Threads a recreation started. */
  readonly children: Array<string>
  answer: Deferred.Deferred<string> | undefined
  request: string | undefined
}

type Fields = {readonly type: string} & Readonly<Record<string, unknown>>
type Recreate = CommandInputDecoded<'recreate'>

const harness = (id: string, name: string, models: AgentHarness['models']): AgentHarness => ({
  id,
  name,
  ready: true,
  models,
})
const EFFORTS = ['low', 'medium', 'high'].map(id => ({id, label: `${id.charAt(0).toUpperCase()}${id.slice(1)}`}))
const HARNESSES = [
  harness('claude', 'Claude Code', [
    {id: 'claude/claude-opus-5-6', name: 'Opus 5.6', efforts: EFFORTS, effort: 'high'},
    {id: 'claude/claude-haiku-5-5', name: 'Haiku 5.5', efforts: []},
  ]),
  harness('codex', 'Codex', [{id: 'codex/gpt-codex', name: 'GPT Codex', efforts: EFFORTS, effort: 'medium'}]),
]
const DEFAULT_MODEL = 'claude/claude-opus-5-6'

/** After these the list of conversations reads differently, as in the daemon. */
const TELLING = /^(thread|run|request|step)\./
const OPEN = new Set(['queued', 'running', 'waiting_children', 'paused', 'waiting'])

const titleOf = (text: string) => {
  const line = text.trim().split('\n')[0] ?? ''
  return line.length <= 70 ? line : `${line.slice(0, 70).replace(/\s+\S*$/, '')}…`
}

export const makeAgents = Effect.fn('makeAgents')(function* (host: Host) {
  const feed = yield* PubSub.unbounded<{readonly thread: string; readonly part: WatchPart}>()
  const talks = new Map<string, Talk>()
  let signedIn = true
  let gseq = 0
  let ids = 0
  const nextId = (prefix: string) => `${prefix}_fake${(ids += 1)}`
  const beat = (times = 1) => Effect.sleep(Duration.times(Duration.fromInputUnsafe(host.pace), times))
  const now = Effect.map(Clock.currentTimeMillis, millis => new Date(millis).toISOString())

  const emit = Effect.fnUntraced(function* (talk: Talk, run: string, event: Fields, live = false) {
    const at = yield* now
    const base = {at, project: talk.session, thread: talk.thread, run, event}
    const part = live
      ? {...base, live: true as const, after: gseq}
      : {...base, gseq: (gseq += 1), stream: {kind: 'run' as const, id: run}, seq: gseq}
    talk.timeline = applyEvent(talk.timeline, part)
    talk.updatedAt = at
    yield* PubSub.publish(feed, {thread: talk.thread, part: {type: 'event', event: part}})
    if (TELLING.test(event.type))
      yield* host.publish({type: 'agents.changed', session: talk.session, thread: talk.thread, at})
  })

  const newTalk = (session: string, agent: string, title: string, at: string, hidden = false): Talk => {
    const thread = nextId('thr')
    const talk: Talk = {
      thread,
      session,
      agent,
      hidden,
      timeline: {thread, title, status: 'idle', totalRuns: 0, hasMore: false, hasNewer: false, after: gseq, runs: []},
      updatedAt: at,
      fiber: undefined,
      said: [],
      children: [],
      answer: undefined,
      request: undefined,
    }
    talks.set(thread, talk)
    return talk
  }

  const begin = Effect.fnUntraced(function* (
    talk: Talk,
    text: string,
    pictures: ReadonlyArray<string>,
    model: string | undefined,
  ) {
    const run = nextId('run')
    yield* emit(talk, run, {
      type: 'run.started',
      run,
      thread: talk.thread,
      project: talk.session,
      agent: talk.agent,
      origin: {kind: 'caller'},
      input: {
        kind: 'message',
        text,
        ...(pictures.length === 0
          ? {}
          : {
              attachments: pictures.map(path => ({
                id: `att_${path.length}`,
                name: path.split('/').at(-1) ?? path,
                mediaType: 'image/jpeg',
              })),
            }),
      },
      models: [model ?? DEFAULT_MODEL],
      permissions: 'auto',
    })
    yield* emit(
      talk,
      run,
      talk.agent === RECREATE
        ? {type: 'job.started'}
        : {type: 'attempt.started', model: model ?? DEFAULT_MODEL, session: 'fake', resumed: false, preamble: 'none'},
    )
    return run
  })

  /** Words as they come, then the whole. */
  const write = Effect.fnUntraced(function* (talk: Talk, run: string, kind: 'message' | 'reasoning', text: string) {
    const item = nextId('item')
    yield* emit(talk, run, {type: `${kind}.started`, item}, true)
    let offset = 0
    for (const piece of text.match(/\S+\s*/g) ?? []) {
      yield* beat(0.06)
      yield* emit(talk, run, {type: `${kind}.delta`, item, text: piece, offset}, true)
      offset += piece.length
    }
    yield* emit(talk, run, {type: `${kind}.completed`, item, text})
  })

  const command = Effect.fnUntraced(function* (talk: Talk, name: string, input: object) {
    const request = yield* Effect.orDie(
      Schema.decodeUnknownEffect(InvokeRequest)({
        command: name,
        input,
        session: talk.session,
        client: `agent.${talk.agent}`,
      }),
    )
    yield* Effect.ignore(host.invoke(request))
  })

  const picture = Effect.fnUntraced(function* (
    talk: Talk,
    name: string,
    views: ReadonlyArray<string>,
    reference?: string,
  ) {
    const renders = yield* Effect.forEach(views, view => host.render(talk.session, view))
    const path = `/fake/renders/${talk.session}/${nextId(name)}.png`
    const given = reference === undefined ? undefined : host.files.get(reference)
    host.files.set(path, yield* Effect.promise(() => besides(given, renders)))
    return path
  })

  const tool = <E>(
    talk: Talk,
    run: string,
    name: string,
    input: object,
    work: Effect.Effect<string, E>,
    status: 'completed' | 'failed' = 'completed',
  ) =>
    Effect.gen(function* () {
      const item = nextId('item')
      const told = {item, title: name, kind: 'other', tool: `mcp__nest__${name}`}
      yield* emit(talk, run, {type: 'tool.started', ...told, input})
      yield* beat(1.5)
      const text = yield* work
      const shows = status === 'completed' && text.includes('.png')
      yield* emit(talk, run, {
        type: 'tool.completed',
        ...told,
        status,
        output: [{type: 'text', text}, ...(shows ? [{type: 'image', data: '', mimeType: 'image/png'}] : [])],
      })
    })

  const edit = (
    talk: Talk,
    run: string,
    {script, edits}: {readonly script: string; readonly edits: ReadonlyArray<readonly [string, object]>},
    view: string,
  ) =>
    tool(
      talk,
      run,
      'exh_run',
      {script, views: [view]},
      Effect.gen(function* () {
        for (const [name, input] of edits) yield* command(talk, name, input)
        const path = yield* picture(talk, 'look', [view])
        return JSON.stringify({changes: edits.map(([name]) => name), sheet: {path, views: [view]}}, null, 2)
      }),
    )

  const guide = (talk: Talk, run: string, topic: string) =>
    tool(talk, run, 'exh_guide', {topic}, Effect.succeed(`# ${topic}\nThe ids, ranges and examples would be here.`))

  /** One answer of the agent a person talks to. */
  const chat = Effect.fnUntraced(function* (talk: Talk, run: string, text: string) {
    yield* beat()
    const asks = (word: string) => text.toLowerCase().includes(word)
    const trouble = asks('limit')
      ? {kind: 'usage_limit', message: 'usage limit reached'}
      : asks('sign in')
        ? {kind: 'auth', message: 'not signed in'}
        : asks('fail')
          ? {kind: 'provider', message: 'overloaded'}
          : undefined
    if (trouble !== undefined) {
      const error = {_tag: 'ModelsExhausted', attempts: [{model: DEFAULT_MODEL, error: trouble}]}
      return yield* emit(talk, run, {type: 'run.failed', error})
    }
    yield* write(
      talk,
      run,
      'reasoning',
      'They want a change of the character. I look up the controls first, then change one thing and look at it.',
    )
    yield* guide(talk, run, 'body,hair')
    yield* write(talk, run, 'message', 'I start with the waist and the colour of the hair, then look at the result.')
    yield* edit(
      talk,
      run,
      {
        script: "body.set({waist: 63})\nhair.color('#5a3a2c')\nrender('front')",
        edits: [
          ['body.set', {values: {waist: 63}}],
          ['hair.color', {color: '#5a3a2c'}],
        ],
      },
      'front',
    )
    yield* tool(
      talk,
      run,
      'exh_call',
      {command: 'face.age', input: {age: 300}},
      Effect.succeed('{"error":{"code":"INVALID_INPUT","message":"age: at most 90"}}'),
      'failed',
    )
    yield* tool(
      talk,
      run,
      'exh_call',
      {command: 'render', input: {view: 'face'}},
      Effect.map(picture(talk, 'face', ['face']), path => JSON.stringify({path, view: 'face'})),
    )
    for (const more of talk.said.splice(0))
      yield* write(talk, run, 'message', `And I keep in mind: “${titleOf(more)}”.`)
    const answer = [
      'The waist is **slimmer** and the hair is a *warm brown* now.',
      '',
      '- The body keeps its height',
      '- The hair keeps its cut',
      '',
      'If it is too much, say so, or use `undo`.',
    ].join('\n')
    yield* write(talk, run, 'message', answer)
    for (const more of talk.said.splice(0)) yield* write(talk, run, 'message', `I also heard: “${titleOf(more)}”.`)
    yield* emit(talk, run, {type: 'run.succeeded', text: answer, model: DEFAULT_MODEL})
  })

  const start = Effect.fnUntraced(function* (talk: Talk, work: Effect.Effect<unknown, unknown>) {
    talk.fiber = yield* Effect.forkIn(work, host.scope)
  })

  const present = Effect.fnUntraced(function* (session: string) {
    const request = yield* Effect.orDie(
      Schema.decodeUnknownEffect(InvokeRequest)({command: 'session.open', input: {name: session}, client: 'agent'}),
    )
    yield* host.invoke(request)
  })

  /** The job, with the steps the daemon's has. */
  const recreation = Effect.fnUntraced(function* (job: Talk, run: string, input: Recreate) {
    const at = yield* now
    const step = <E>(name: string, work: Effect.Effect<unknown, E>) =>
      Effect.gen(function* () {
        yield* emit(job, run, {type: 'step.started', step: name, kind: 'step'})
        const value = yield* work
        yield* emit(job, run, {type: 'step.completed', step: name, ...(value === undefined ? {} : {value})})
      })
    const agent = Effect.fnUntraced(function* <E>(
      name: string,
      child: Talk,
      message: string,
      output: unknown,
      work: (child: Talk, run: string) => Effect.Effect<void, E>,
    ) {
      if (!job.children.includes(child.thread)) job.children.push(child.thread)
      const childRun = yield* begin(child, message, [], input.model)
      yield* emit(job, run, {type: 'step.started', step: name, kind: 'agent', run: childRun})
      yield* beat()
      yield* work(child, childRun)
      yield* emit(child, childRun, {
        type: 'run.succeeded',
        text: 'Done.',
        ...(output === undefined ? {} : {output}),
      })
      yield* emit(job, run, {
        type: 'step.completed',
        step: name,
        value: {thread: child.thread, ...(output === undefined ? {} : {output})},
      })
    })
    const refuse = Effect.fnUntraced(function* (name: string, message: string) {
      yield* emit(job, run, {type: 'step.started', step: name, kind: 'step'})
      yield* emit(job, run, {type: 'step.failed', step: name, error: {reason: 'failed', message}})
      yield* emit(job, run, {type: 'run.failed', error: {_tag: 'JobError', step: name, message}})
    })
    const {pictures, rounds, ask, notes} = input
    const adult = !/\bchild\b/i.test(notes)

    yield* step('pictures', Effect.succeed({ids: pictures.map((_, index) => `att_${index}`)}))
    yield* agent(
      'study',
      newTalk(job.session, 'student', 'Studies the pictures', at, true),
      'Study these pictures of one person.',
      {...STUDY, adult},
      (child, childRun) =>
        Effect.gen(function* () {
          yield* write(
            child,
            childRun,
            'reasoning',
            'I go through the outline, the thirds of the face, then the hair and the clothes.',
          )
          yield* write(
            child,
            childRun,
            'message',
            'A long lower third, high cheekbones and a narrow bridge set this face apart.',
          )
          yield* tool(child, childRun, 'submit_result', {summary: STUDY.summary}, Effect.succeed('Taken.'))
        }),
    )
    if (!adult) return yield* refuse('adult', 'exhuman recreates adults only, and this person looks younger than 18.')

    const maker = newTalk(job.session, ARTIST, STUDY.summary, at, true)
    for (const stage of RECREATE_STAGES) {
      if (/\bfail\b/i.test(notes) && stage === 'hair')
        return yield* refuse('hair-make-1', 'The AI service had a problem and did not answer.')
      let number = 0
      let wish: string | undefined
      for (;;) {
        const {kept, last} = yield* rework(stage, number, wish)
        number = last
        yield* step(stepName(stage, 'keep', last), Effect.succeed({kept}))
        if (!ask) break
        const said = yield* question(stage, last)
        if (said === '') break
        wish = said
      }
    }
    yield* step(
      'save',
      Effect.gen(function* () {
        const project = `/fake/exports/${job.session}/recreated-${run}.exhuman`
        host.files.set(project, new TextEncoder().encode('exhuman fake project'))
        const sheet = yield* picture(job, 'sheet', ['front', 'three-quarter', 'back', 'face'])
        return {project, sheet}
      }),
    )
    yield* emit(job, run, {type: 'run.succeeded', text: 'Done.'})

    function rework(stage: RecreateStageId, before: number, wish: string | undefined) {
      return Effect.gen(function* () {
        let kept = before + 1
        let best = -1
        let last = before
        for (let round = 0; round < rounds; round += 1) {
          last += 1
          const moves = MOVES[stage]
          const move = moves[Math.min(last, moves.length) - 1]
          const brief = wish === undefined ? `Now make the ${stage}.` : `The person wants this changed:\n${wish}`
          yield* agent(stepName(stage, 'make', last), maker, brief, undefined, (child, childRun) =>
            Effect.gen(function* () {
              if (round === 0) yield* guide(child, childRun, stage === 'figure' ? 'match,body' : stage)
              if (move === undefined) return
              yield* write(child, childRun, 'message', move.say)
              yield* edit(child, childRun, move, stage === 'face' || stage === 'hair' ? 'face' : 'front')
              for (const more of child.said.splice(0))
                yield* write(child, childRun, 'message', `Understood: “${titleOf(more)}”. I take that in.`)
            }),
          )
          yield* step(
            stepName(stage, 'show', last),
            Effect.gen(function* () {
              const views = stage === 'face' || stage === 'hair' ? ['face', 'face-left'] : ['front']
              const shown = yield* Effect.forEach(views, view => picture(job, `${stage}-${view}`, [view], pictures[0]))
              yield* beat()
              return {pictures: shown, attached: [], views}
            }),
          )
          const rulings = RULINGS[stage]
          const ruling = rulings[Math.min(last, rulings.length) - 1]
          const critic = newTalk(job.session, 'critic', `Judges the ${stage}`, at, true)
          yield* agent(stepName(stage, 'judge', last), critic, `Judge the ${stage}.`, ruling, (child, childRun) =>
            Effect.gen(function* () {
              yield* write(child, childRun, 'message', 'I compare feature by feature, the outline first.')
              yield* tool(child, childRun, 'submit_result', {score: ruling?.score}, Effect.succeed('Taken.'))
            }),
          )
          const score = ruling?.score ?? 0
          if (score >= best) {
            best = score
            kept = last
          }
          if (score >= 8) break
        }
        return {kept, last}
      })
    }

    /** What the person says to a part: nothing when it is good. */
    function question(stage: RecreateStageId, number: number) {
      return Effect.gen(function* () {
        const name = stepName(stage, 'ask', number)
        const request = nextId('req')
        const answer = yield* Deferred.make<string>()
        job.answer = answer
        job.request = request
        const payload = {id: name, title: `Is the ${stage} right?`, questions: []}
        yield* emit(job, run, {type: 'step.started', step: name, kind: 'ask', request})
        yield* emit(job, run, {type: 'request.opened', request, kind: 'question', payload})
        yield* emit(job, run, {
          type: 'run.waiting',
          wait: nextId('wait'),
          mode: 'all',
          targets: [],
          requests: [request],
        })
        const said = yield* Deferred.await(answer)
        job.answer = undefined
        yield* emit(job, run, {type: 'request.resolved', request, response: {answers: {answer: said}}})
        yield* emit(job, run, {type: 'run.resumed', reason: 'answer'})
        yield* emit(job, run, {type: 'step.completed', step: name})
        return said
      })
    }
  })

  const talkOf = ({thread, session, agent, timeline, updatedAt}: Talk): AgentTalk => ({
    thread,
    session,
    kind: agent === RECREATE ? 'recreate' : 'chat',
    title: timeline.title,
    updatedAt,
    running: ['queued', 'running', 'waiting_children', 'paused'].includes(timeline.status),
    waiting: timeline.status.startsWith('waiting') && timeline.status !== 'waiting_children',
  })

  const found = (thread: string) => {
    const talk = talks.get(thread)
    return talk === undefined
      ? Effect.fail(new NotFound({resource: 'agentThread', id: thread, hint: 'agent.list has them all.'}))
      : Effect.succeed(talk)
  }

  const recreationIn = (talk: Talk) => {
    const read = recreationOf(talk.timeline)
    const working = [...talks.values()].find(
      ({thread, timeline}) => talk.children.includes(thread) && timeline.status === 'running',
    )
    const maker = [...talks.values()].find(({thread, agent}) => talk.children.includes(thread) && agent === ARTIST)
    return {
      ...read,
      ...(talk.input === undefined ? {} : {input: talk.input}),
      ...(working === undefined ? {} : {now: working.thread}),
      ...(maker === undefined ? {} : {maker: maker.thread}),
    }
  }

  const theRecreation = Effect.fnUntraced(function* (thread: string | undefined, session: string) {
    const talk =
      thread === undefined
        ? [...talks.values()].findLast(one => one.session === session && one.agent === RECREATE)
        : yield* found(thread)
    if (talk?.agent !== RECREATE) return yield* new NotFound({resource: 'recreation', id: session})
    return talk
  })

  const stop = Effect.fnUntraced(function* (talk: Talk) {
    const all = [...talk.children.flatMap(thread => talks.get(thread) ?? []), talk]
    if (talk.fiber !== undefined) yield* Fiber.interrupt(talk.fiber)
    let stopped = false
    for (const one of all)
      for (const {run, state} of one.timeline.runs)
        if (OPEN.has(state)) {
          stopped = true
          yield* emit(one, run, {type: 'run.cancelled'})
        }
    return stopped
  })

  const ready = Effect.suspend(() =>
    signedIn
      ? Effect.void
      : Effect.fail(
          new FeatureUnavailable({
            feature: 'agents',
            reason: 'No coding agent on this computer can run now.',
            hint: 'Install and sign in to Claude Code or Codex.',
          }),
        ),
  )

  const send = Effect.fnUntraced(function* (input: CommandInputDecoded<'agent.send'>, session: string) {
    yield* ready
    const {text, pictures = [], model} = input
    let talk = input.thread === undefined ? undefined : yield* found(input.thread)
    if (talk?.agent === RECREATE) {
      const {maker} = recreationIn(talk)
      if (maker === undefined)
        return yield* new InvalidInput({
          reason: 'The pictures are still being studied, so there is nobody to tell it yet.',
          hint: 'Try again in a minute.',
        })
      talk = yield* found(maker)
    }
    talk ??= newTalk(session, ARTIST, titleOf(text), yield* now)
    const working = talk.timeline.runs.find(({state}) => state === 'running')
    if (working !== undefined) {
      talk.said.push(text)
      const where =
        pictures.length === 0 ? [] : [`The attached pictures, as the path a command takes: ${pictures.join(', ')}`]
      yield* emit(talk, working.run, {
        type: 'turn.steered',
        turn: 'turn_1',
        input: {kind: 'steer', text: [text, ...where].join('\n\n')},
      })
      return {thread: talk.thread, session: talk.session}
    }
    yield* present(session)
    const run = yield* begin(talk, text, pictures, model)
    yield* start(talk, chat(talk, run, text))
    return {thread: talk.thread, session: talk.session}
  })

  const run = Effect.fnUntraced(function* (name: string, given: unknown, session: string) {
    switch (name) {
      case 'agent.models':
        return {
          harnesses: signedIn
            ? HARNESSES
            : HARNESSES.map(one => ({...one, ready: false, problem: `${one.name} is not signed in.`})),
          model: signedIn ? DEFAULT_MODEL : null,
        }
      case 'agent.list': {
        const {all} = given as CommandInputDecoded<'agent.list'>
        const seen = [...talks.values()].filter(talk => !talk.hidden && (all || talk.session === session))
        return {talks: seen.map(talkOf).toSorted((a, b) => b.updatedAt.localeCompare(a.updatedAt))}
      }
      case 'agent.send':
        return yield* send(given as CommandInputDecoded<'agent.send'>, session)
      case 'agent.read': {
        const talk = yield* found((given as CommandInputDecoded<'agent.read'>).thread)
        const messages = talk.timeline.runs.flatMap(({prompt, text}) => [
          {by: 'person', text: prompt},
          ...(text === undefined ? [] : [{by: 'agent', text}]),
        ])
        return {...talkOf(talk), messages}
      }
      case 'agent.stop':
        return {stopped: yield* stop(yield* found((given as CommandInputDecoded<'agent.stop'>).thread))}
      case 'agent.forget': {
        const talk = yield* found((given as CommandInputDecoded<'agent.forget'>).thread)
        yield* stop(talk)
        for (const thread of [...talk.children, talk.thread]) talks.delete(thread)
        yield* host.publish({type: 'agents.changed', session, thread: talk.thread, at: yield* now})
        return {forgotten: true}
      }
      case 'recreate': {
        yield* ready
        const input = given as Recreate
        const busy = [...talks.values()].find(
          talk =>
            talk.agent === RECREATE && talk.session === session && OPEN.has(talk.timeline.runs.at(-1)?.state ?? ''),
        )
        if (busy !== undefined)
          return yield* new InvalidInput({
            reason: `Session "${session}" is being recreated already.`,
            hint: 'Stop it first.',
          })
        yield* present(session)
        const job = newTalk(session, RECREATE, input.notes === '' ? 'Recreation' : titleOf(input.notes), yield* now)
        job.input = {...input, model: input.model ?? 'claude/claude-opus-5-6'}
        const jobRun = yield* begin(
          job,
          input.notes === '' ? 'Recreate this person.' : input.notes,
          input.pictures,
          input.model,
        )
        yield* start(job, recreation(job, jobRun, input))
        return {thread: job.thread, session}
      }
      case 'recreate.status':
        return recreationIn(yield* theRecreation((given as CommandInputDecoded<'recreate.status'>).thread, session))
      case 'recreate.answer': {
        const {thread, change} = given as CommandInputDecoded<'recreate.answer'>
        const {answer} = yield* theRecreation(thread, session)
        if (answer === undefined) return yield* new InvalidInput({reason: 'Nothing waits for an answer.'})
        yield* Deferred.succeed(answer, change ?? '')
        return {approved: change === undefined}
      }
    }
    return yield* new FeatureUnavailable({feature: name, reason: 'The fake backend does not have it.'})
  })

  const watch = (thread: string): Stream.Stream<WatchPart, NotFound> =>
    Stream.unwrap(
      Effect.gen(function* () {
        const talk = yield* found(thread)
        // Subscribed before the timeline is read, so nothing falls between them.
        const parts = yield* PubSub.subscribe(feed)
        return Stream.concat(
          Stream.make<ReadonlyArray<WatchPart>>({type: 'timeline', timeline: talk.timeline}),
          Stream.fromSubscription(parts).pipe(
            Stream.filter(one => one.thread === thread),
            Stream.map(one => one.part),
          ),
        )
      }),
    )

  const keepPicture = (bytes: Uint8Array) =>
    Effect.sync(() => {
      const path = `/fake/agents/pictures/${nextId('given')}.jpg`
      host.files.set(path, bytes)
      return {path}
    })

  return {
    run,
    watch,
    keepPicture,
    signIn: (value: boolean) => {
      signedIn = value
    },
  }
})
