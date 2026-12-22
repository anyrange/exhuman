// How commands look up the engine's controls and round what they report.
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
export function findControl<T extends {readonly id: string | number; readonly label?: string | undefined}>(
  list: readonly T[],
  key: string,
  kind = 'control',
): T {
  const wanted = loose(key)
  const match =
    list.find(c => String(c.id) === String(key)) ??
    list.find(c => loose(c.id) === wanted) ??
    list.find(c => loose(c.label) === wanted)
  if (!match)
    throw Error('Unknown ' + kind + ' "' + key + '". Valid: ' + list.map(c => keyOf(c.label ?? c.id)).join(', '))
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
