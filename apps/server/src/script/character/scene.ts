// name and scene.
import {SCENE_STYLES} from '@exhuman/contracts'
import * as Effect from 'effect/Effect'
import {changeLine} from '../changes.ts'
import {differing, given, orNothing, readFields, readObject, valuesOf, type Field} from './check.ts'
import {linesOf, type Edit, type Section} from './section.ts'

export const nameSection: Section = {
  plan: ({read, issues}, value) =>
    Effect.gen(function* () {
      const {value: now} = yield* read('state.get', {path: 'name'})
      if (typeof value !== 'string' || !value.trim() || value.length > 80) {
        issues.add('name', `got ${JSON.stringify(value)}, expected a name of 1 to 80 characters`)
        return []
      }
      return now === value
        ? []
        : [
            {
              command: 'state.set',
              input: {path: 'name', value},
              changes: [changeLine('name', now ?? null, value)],
              path: 'name',
            },
          ]
    }),
  get: ({read}) => Effect.map(read('state.get', {path: 'name'}), ({value}) => (value ? value : undefined)),
}

interface Light {
  readonly key: string
  readonly label: string
  readonly min: number
  readonly max: number
  readonly default: number
  readonly value: number
}

const lightFields = (controls: ReadonlyArray<Light>): ReadonlyArray<Field> =>
  controls.map(({key, label, min, max, default: initial, value}) => ({
    key,
    label,
    kind: 'number',
    min,
    max,
    now: value,
    initial,
  }))

const placeFields = (scene: any, lights: ReadonlyArray<string>): ReadonlyArray<Field> => [
  {key: 'light', kind: 'choice', choices: lights, now: scene.mood},
  {key: 'floor', kind: 'flag', now: scene.floor ?? false, initial: false},
  {key: 'backdrop', kind: 'color', choices: ['none'], now: scene.backdrop ?? 'none', initial: 'none'},
  {key: 'style', kind: 'choice', choices: SCENE_STYLES, now: scene.drawn?.style ?? 'realistic', initial: 'realistic'},
  {key: 'lines', kind: 'number', min: 0, max: 100, now: scene.drawn?.lines ?? 50, initial: 50},
  {key: 'shadow', kind: 'number', min: 0, max: 100, now: scene.drawn?.shadow ?? 100, initial: 100},
]
const drawnKeys = ['style', 'lines', 'shadow']

export const sceneSection: Section = {
  plan: ({read, fixed, issues}, value) =>
    Effect.gen(function* () {
      const scene = yield* read('scene.params', {})
      const {lights}: {lights: ReadonlyArray<{id: string}>} = yield* fixed('catalog.list', {kind: 'lights'})
      const wanted = readObject(issues, 'scene', typeof value === 'string' ? {light: value} : value)
      if (wanted === undefined) return []
      const place = placeFields(
        scene,
        lights.map(({id}) => id),
      )
      const some = differing(readFields(issues, 'scene', wanted, [...place, ...lightFields(scene.controls)]))
      const {light, floor, backdrop, style, lines, shadow, ...values} = valuesOf(some)
      const lit = some.filter(({field}) => field.key !== 'backdrop' && !drawnKeys.includes(field.key))
      const drawn = some.filter(({field}) => drawnKeys.includes(field.key))
      const edits: Array<Edit> = []
      if (lit.length)
        edits.push({
          command: 'scene.light',
          input: {
            ...(light === undefined ? {} : {mood: light}),
            ...(floor === undefined ? {} : {floor}),
            values,
          },
          changes: linesOf(lit),
          path: 'scene',
        })
      if (backdrop !== undefined)
        edits.push({
          command: 'scene.backdrop',
          input: {color: backdrop},
          changes: linesOf(some.filter(({field}) => field.key === 'backdrop')),
          path: 'scene',
        })
      if (drawn.length)
        edits.push({
          command: 'scene.style',
          input: {
            ...(style === undefined ? {} : {style}),
            ...(lines === undefined ? {} : {lines}),
            ...(shadow === undefined ? {} : {shadow}),
          },
          changes: linesOf(drawn),
          path: 'scene',
        })
      return edits
    }),
  get: ({read}) =>
    Effect.map(read('scene.params', {}), scene =>
      orNothing(given([...placeFields(scene, []), ...lightFields(scene.controls)])),
    ),
}
