// `character`: brings the character to what an object says, and `character.get`: says what it is.
import {CHARACTER_SECTION_NAMES, InvalidInput, type CharacterSection} from '@exhuman/contracts'
import * as Effect from 'effect/Effect'
import type {SessionCaller} from '../../commands/handler.ts'
import {changeLine} from '../changes.ts'
import {bodySection} from './body.ts'
import {makeIssues, readChoice, unknownKey, type Plain} from './check.ts'
import {expressionSection, faceSection} from './face.ts'
import {beardSection, hairSection, stubbleSection} from './hair.ts'
import {browsSection, eyesSection, lashesSection, lipsSection, makeupSection, skinSection} from './look.ts'
import {outfitSection} from './outfit.ts'
import {feetSection, handsSection, poseSection} from './pose.ts'
import {nameSection, sceneSection} from './scene.ts'
import type {Edit, Reader, Section} from './section.ts'

const SECTIONS: Readonly<Record<Exclude<CharacterSection, 'preset'>, Section>> = {
  name: nameSection,
  body: bodySection,
  face: faceSection,
  skin: skinSection,
  eyes: eyesSection,
  brows: browsSection,
  lashes: lashesSection,
  lips: lipsSection,
  makeup: makeupSection,
  hair: hairSection,
  beard: beardSection,
  stubble: stubbleSection,
  outfit: outfitSection,
  pose: poseSection,
  hands: handsSection,
  feet: feetSection,
  expression: expressionSection,
  scene: sceneSection,
}

const PRESETS = [{id: 'asian'}, {id: 'neutral'}]

/** Answers that are the same for every character of this daemon. */
const constant = new Map<string, unknown>()

type Caller = Pick<SessionCaller, 'call'> & {readonly cwd?: string | undefined}

const makeReader = ({call, cwd}: Caller) => {
  const issues = makeIssues()
  const notes = new Set<string>()
  const answers = new Map<string, unknown>()
  const cached =
    (kept: Map<string, unknown>) =>
    (command: string, input: unknown = {}) =>
      Effect.suspend(() => {
        const key = `${command} ${JSON.stringify(input)}`
        if (kept.has(key)) return Effect.succeed(kept.get(key) as any)
        return Effect.tap(call(command, input), answer => Effect.sync(() => kept.set(key, answer)))
      })
  const reader: Reader = {
    read: cached(answers),
    fixed: cached(constant),
    issues,
    cwd,
    note: text => notes.add(text),
  }
  const failure = Effect.suspend(() => {
    const error = issues.error()
    return error === undefined ? Effect.void : Effect.fail(error)
  })
  return {reader, notes, failure, forget: () => answers.clear()}
}

const signature = ({command, input, path}: Edit) => JSON.stringify([command, input, path])

/** Bring the character of a session to `wanted`. Gives what was changed, in words. */
export const declare = Effect.fn('character.declare')(function* ({call, cwd}: Caller, wanted: Plain) {
  const {reader, notes, failure, forget} = makeReader({call, cwd})
  const {issues} = reader
  const changes: Array<string> = []
  for (const key of Object.keys(wanted))
    if (!CHARACTER_SECTION_NAMES.some(name => name === key)) unknownKey(issues, '', key, CHARACTER_SECTION_NAMES)

  if (wanted.preset !== undefined) {
    const preset = readChoice(issues, 'preset', wanted.preset, PRESETS)
    const {value: now} = yield* reader.read('state.get', {path: 'preset'})
    if (preset !== undefined && preset !== now) {
      yield* call('session.reset', {preset})
      changes.push(changeLine('preset', now ?? null, preset))
      forget()
    }
  }

  const sections = CHARACTER_SECTION_NAMES.flatMap(name =>
    name === 'preset' || wanted[name] === undefined ? [] : [{section: SECTIONS[name], value: wanted[name]}],
  )
  // Everything is read before anything is edited, so all mistakes come at once.
  for (const {section, value} of sections) yield* section.plan(reader, value)
  yield* failure

  for (const {section, value} of sections) {
    const done = new Set<string>()
    for (;;) {
      const edits = yield* section.plan(reader, value)
      yield* failure
      const next = edits.filter(edit => !done.has(signature(edit)))
      for (const edit of edits) if (!next.includes(edit)) yield* refused(edit, reader)
      if (!next.length) break
      for (const edit of next) {
        done.add(signature(edit))
        const answer = yield* call(edit.command, edit.input)
        changes.push(...edit.changes)
        for (const note of edit.notes?.(answer) ?? []) notes.add(note)
      }
      forget()
    }
  }
  return {changes, ...(notes.size ? {notes: [...notes]} : {})}
})

/** An edit that ran and is still wanted: the editor keeps another value. */
const refused = ({command, path, changes}: Edit, {note}: Reader) => {
  if (command === 'clothing.add')
    return Effect.fail(
      new InvalidInput({
        reason: `${path}: this garment takes the place of another one in the list; both cannot be worn.`,
        hint: 'Leave one of them out.',
      }),
    )
  return Effect.sync(() => {
    for (const change of changes) note(`${change}: the editor keeps its own value`)
  })
}

/** The character of a session as the object that `declare` takes. */
export const describeCharacter = Effect.fn('character.describe')(function* (
  {call}: Pick<SessionCaller, 'call'>,
  only: ReadonlyArray<CharacterSection> = CHARACTER_SECTION_NAMES,
) {
  const {reader, notes} = makeReader({call})
  const character: Record<string, unknown> = {}
  for (const name of CHARACTER_SECTION_NAMES) {
    if (!only.includes(name)) continue
    const value =
      name === 'preset' ? (yield* reader.read('state.get', {path: 'preset'})).value : yield* SECTIONS[name].get(reader)
    if (value !== undefined && value !== null) character[name] = value
  }
  return {character, notes: [...notes]}
})
