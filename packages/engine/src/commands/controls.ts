// How commands look up the engine's controls and round what they report.
import {closestNames} from '@exhuman/contracts'
import type {EngineApi} from '../host/page-api.ts'
import type {EpicEngine, HeadRuntime} from '../types/engine.ts'
import type {EpicFrame} from '../types/frame.ts'

/** Agents name controls by label ("High Hip", "high-hip", "highHip") or id. */
export const keyOf = (label: unknown): string =>
  String(label)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
/** A name without case or punctuation, so "Plain Tee" and "plain-tee" are the same. */
export const loose = (text: unknown): string =>
  String(text)
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '')
interface Named {
  readonly id: string | number
  readonly label?: string | undefined
}

/** The control a key names, by id or label, in any case and with any separators. */
export function matchControl<T extends Named>(list: readonly T[], key: string): T | undefined {
  const wanted = loose(key)
  return (
    list.find(c => String(c.id) === String(key)) ??
    list.find(c => loose(c.id) === wanted) ??
    list.find(c => loose(c.label) === wanted)
  )
}

export const namedKeys = (keys: readonly string[]): Named[] => keys.map(id => ({id}))

/** Names the closest keys first: a list of 200 valid keys is no help for one typo. */
export function unknownControl(list: readonly Named[], key: string, kind = 'control'): string {
  const keys = list.map(c => (typeof c.id === 'string' ? c.id : keyOf(c.label ?? c.id)))
  const near = closestNames(key, keys)
  const valid = near.length && keys.length > 30 ? '' : ' Valid: ' + keys.join(', ')
  return 'Unknown ' + kind + ' "' + key + '".' + (near.length ? ' Did you mean ' + near.join(', ') + '?' : '') + valid
}

export function findControl<T extends Named>(list: readonly T[], key: string, kind = 'control'): T {
  const match = matchControl(list, key)
  if (!match) throw Error(unknownControl(list, key, kind))
  return match
}
export const round = (v: number, d = 2): number => (Number.isFinite(v) ? Math.round(v * 10 ** d) / 10 ** d : v)

/** `round` for a value that may be missing. */
export const rounded = (v: number | null | undefined): number | null => (v == null ? null : round(v))

/** The Creator engine and its solved frame. Commands support no other engine. */
export function character(h: EngineApi): {body: EpicEngine; model: EpicFrame; head: HeadRuntime} {
  const {body, model} = h.ctx
  if (!('head' in body) || !body.head || !model || !('rest' in model)) throw Error('The character is not ready.')
  return {body, model, head: body.head}
}

/** An object as named fields, for commands that take a path or key from the user. */
export const fieldsOf = (value: unknown): Record<string, unknown> => value as Record<string, unknown>

/** The part of a record or list that `keys` names, for reporting what a command wrote. */
export const pick = (from: Readonly<Record<string, unknown>>, keys: Iterable<string>): Record<string, unknown> =>
  Object.fromEntries([...keys].map(key => [key, from[key]]))

export const checkRange = (label: string, value: number, {min, max}: {min: number; max: number}, unit = ''): void => {
  if (!(value >= min && value <= max)) throw Error(label + ' must be within ' + min + '–' + max + unit + '.')
}
