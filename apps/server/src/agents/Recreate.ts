// The job that recreates a person: study the pictures, then make each part, have it judged by an agent
// that did not make it, and keep the best attempt. `recreationOf` in the contracts reads its steps.
import {Job} from '@anyrange/nest/effect'
import {
  RECREATE,
  RECREATE_STAGES,
  RecreateGiven,
  stepName,
  type RecreateStageId,
  type Ruling,
  type Study,
} from '@exhuman/contracts'
import * as Effect from 'effect/Effect'
import * as Schema from 'effect/Schema'
import {join} from 'node:path'
import {paths} from '../paths.ts'
import * as briefs from './briefs.ts'
import * as crew from './crew.ts'
import type * as Desk from './Desk.ts'

/** Keeps a picture for messages, and gives the id they name it by. */
export type Keep = (path: string) => Effect.Effect<string, unknown>

class Refused extends Schema.TaggedError<Refused>()('Refused', {reason: Schema.String}) {
  override get message() {
    return this.reason
  }
}

const Drawn = Schema.Struct({path: Schema.String})
const drawn = Schema.decodeUnknownEffect(Drawn)

/** What one attempt came to. */
interface Attempt {
  readonly number: number
  readonly ruling: Ruling | undefined
  readonly attached: ReadonlyArray<string>
}

const scoreOf = (attempt: Attempt | undefined) => attempt?.ruling?.score ?? -1
const snapshotOf = (stage: RecreateStageId, number: number) => `recreate ${stage} ${number}`

/** The person's answer to a part: `go`, or what to change. */
export const APPROVE = 'go'
export const ANSWER = 'answer'

export const recreate = (desk: Desk.Desk['Service'], keep: Keep) =>
  Job.make({
    name: RECREATE,
    description: 'Recreates a person from pictures, part by part',
    runData: RecreateGiven,
    run: job =>
      Effect.gen(function* () {
        const {pictures, notes, height, rounds, ask, model, effort} = job.runData
        const session = job.project
        const run = (command: string, input: object) => desk.run({command, input, session, agent: RECREATE})
        const on = {model, ...(effort === undefined ? {} : {options: {effort}}), ...crew.accessFor(model)}
        const attach = (ids: ReadonlyArray<string>) => ({attachments: ids.map(id => ({id}))})

        const {ids} = yield* job.step(
          'pictures',
          Effect.map(
            Effect.forEach(pictures, path => keep(path)),
            ids => ({ids}),
          ),
        )
        const {output: study} = yield* job.agent('study', crew.student, {
          message: briefs.studyBrief(pictures.length, notes),
          title: 'Studies the pictures',
          ...on,
          ...attach(ids),
        })
        if (!study.adult)
          return yield* job.step(
            'adult',
            Effect.fail(new Refused({reason: 'exhuman recreates adults only, and this person looks younger than 18.'})),
          )
        // Someone who opens the session later finds the character as it was before.
        yield* job.step('open', Effect.asVoid(run('snapshot.create', {name: 'before recreate'})))

        const subject: briefs.Subject = {pictures, study: usable(study, pictures.length), notes, height}
        let maker: string | undefined

        const show = (stage: RecreateStageId, number: number) =>
          Effect.gen(function* () {
            const figures = briefs.figuresFor(stage, subject.study.figures)
            const shown = yield* Effect.forEach(figures, ({picture, view, area}, i) =>
              Effect.flatMap(
                run('render.compare', {
                  reference: pictures[picture - 1],
                  view,
                  height: 1100,
                  out: join(paths().renders, session, job.run, `${stage}-${number}-${i + 1}-${view}.png`),
                  ...(area === undefined ? {} : {area}),
                }),
                drawn,
              ),
            )
            const compared = shown.map(({path}) => path)
            return {
              pictures: compared,
              attached: yield* Effect.forEach(compared, keep),
              views: figures.map(({view}) => view),
            }
          })

        for (const stage of RECREATE_STAGES) {
          let number = 0
          let message = briefs.makeBrief(stage, subject, maker === undefined)
          // Again from here when the person wants a change.
          for (;;) {
            let best: Attempt | undefined
            for (let round = 0; round < rounds; round++) {
              number++
              const last: ReadonlyArray<string> | undefined = round === 0 ? undefined : best?.attached
              const made = yield* job.agent(stepName(stage, 'make', number), crew.artist, {
                message,
                ...on,
                ...(maker === undefined
                  ? {title: subject.study.summary.slice(0, 80), ...attach(ids)}
                  : {thread: maker}),
                ...(last === undefined ? {} : attach(last)),
              })
              maker = made.thread
              const seen = yield* job.step(
                stepName(stage, 'show', number),
                Effect.tap(show(stage, number), run('snapshot.create', {name: snapshotOf(stage, number)})),
              )
              const ruling: Ruling | undefined = yield* job
                .agent(stepName(stage, 'judge', number), crew.critic, {
                  message: briefs.judgeBrief(stage, subject, seen.views, best?.ruling),
                  title: `Judges the ${stage}`,
                  ...on,
                  ...attach(seen.attached),
                })
                .pipe(
                  Effect.map(({output}) => output),
                  // An attempt that nobody could judge is still an attempt.
                  Effect.orElseSucceed(() => undefined),
                )
              const attempt = {number, ruling, attached: seen.attached}
              const better = best === undefined || scoreOf(attempt) >= scoreOf(best)
              if (better) best = attempt
              if (scoreOf(attempt) >= briefs.PASS || round === rounds - 1) break
              // The next one starts from the best there is, never from one that made it worse.
              if (!better)
                yield* job.step(
                  `${stage}-back-${number}`,
                  Effect.asVoid(run('snapshot.restore', {name: snapshotOf(stage, best!.number)})),
                )
              message = briefs.reworkBrief(stage, best!.ruling, better)
            }
            const kept = best!.number
            yield* job.step(
              stepName(stage, 'keep', number),
              Effect.as(kept === number ? Effect.void : run('snapshot.restore', {name: snapshotOf(stage, kept)}), {
                kept,
              }),
            )
            if (!ask) break
            const said = yield* job.ask(stepName(stage, 'ask', number), {
              title: `Is the ${stage} right?`,
              questions: [
                {
                  id: ANSWER,
                  prompt: `Is the ${stage} right?`,
                  options: [{id: APPROVE, label: 'Go on'}],
                  allowFreeText: true,
                },
              ],
            })
            const wish = said.status === 'answered' ? String(said.answers[ANSWER] ?? APPROVE) : APPROVE
            if (wish === APPROVE) break
            message = briefs.changeBrief(stage, wish)
          }
        }

        return yield* job.step(
          'save',
          Effect.gen(function* () {
            const base = join(paths().exports, session, `recreated-${job.run}`)
            const project = `${base}.exhuman`
            const sheet = `${base}.png`
            yield* run('session.save', {path: project})
            yield* run('render.sheet', {views: ['front', 'three-quarter', 'back', 'face', 'face-left'], out: sheet})
            return {project, sheet}
          }),
        )
      }),
  })

/** The study with the views that can be shown: of pictures that are there. The first picture when none is. */
const usable = (study: Study, count: number): Study => {
  const figures = study.figures.filter(({picture}) => picture >= 1 && picture <= count)
  return {...study, figures: figures.length > 0 ? figures : [{picture: 1, view: 'face'}]}
}
