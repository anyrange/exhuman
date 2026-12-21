// The parked format. All references are directly visible in the index, including those in redo
// and snapshots. This lets a writer find garbage without opening any previously stored object.
import {createHash} from 'node:crypto'
import {z} from 'zod'
import {Journal, canonical, type JournalEntry, type State} from '../journal.ts'
import type {SessionMeta} from './session.ts'

export const objectName = /^[0-9a-f]{64}$/
const ref = z.string().regex(objectName)
const entryRefs = z.object({before: ref, after: ref, details: ref})
const details = z.object({
  revision: z.number(),
  command: z.string(),
  input: z.unknown().optional(),
  changed: z.array(z.string()),
  at: z.string(),
  client: z.string().optional(),
  coalesce: z.string().optional(),
})
export const indexSchema = z.object({
  version: z.literal(2),
  meta: z.object({
    name: z.string(),
    preset: z.string(),
    createdAt: z.string(),
    source: z.string().optional(),
    savedPath: z.string().optional(),
  }),
  state: ref.nullable(),
  characterName: z.string().nullable(),
  journal: z.object({
    revision: z.number(),
    undo: z.array(entryRefs),
    redo: z.array(entryRefs),
    snapshots: z.array(
      z.object({
        name: z.string(),
        revision: z.number(),
        at: z.string(),
        hash: z.string(),
        state: ref,
        note: z.string().optional(),
      }),
    ),
  }),
})
export type ParkedIndex = z.infer<typeof indexSchema>

export function digest(text: string) {
  return createHash('sha256').update(text).digest('hex')
}

export function encodeJournal(
  meta: SessionMeta,
  state: State | null,
  journal: Journal,
  objects: Set<string>,
  ids: WeakMap<object, string>,
) {
  const pending = new Map<string, string>()
  const reachable = new Set<string>()
  // Page reads are detached JSON snapshots. Journal entries are replaced on coalesce, so
  // their metadata and each retained state only need to be serialized once per live session.
  const intern = (key: object, value: () => object) => {
    let id = ids.get(key)
    if (!id || (!objects.has(id) && !pending.has(id))) {
      const bytes = canonical(value())
      id = digest(bytes)
      ids.set(key, id)
      if (!objects.has(id)) pending.set(id, bytes)
    }
    reachable.add(id)
    return id
  }
  const stateRef = (s: State) => intern(s, () => s)
  const step = (entry: JournalEntry) => {
    const {before, after, ...metadata} = entry
    return {before: stateRef(before), after: stateRef(after), details: intern(entry, () => metadata)}
  }
  const index: ParkedIndex = {
    version: 2,
    meta,
    state: state && stateRef(state),
    characterName: typeof state?.name === 'string' ? state.name : null,
    journal: {
      revision: journal.revision,
      undo: journal.undo.map(step),
      redo: journal.redo.map(step),
      snapshots: [...journal.snapshots.values()].map(s => ({...s, state: stateRef(s.state)})),
    },
  }
  return {index, pending, reachable}
}

export async function decodeJournal(
  index: ParkedIndex,
  read: (id: string) => Promise<string>,
  ids?: WeakMap<object, string>,
) {
  const cache = new Map<string, State>()
  const object = async (id: string) => {
    const cached = cache.get(id)
    if (cached) return cached
    const bytes = await read(id)
    if (digest(bytes) !== id) throw new Error('Parked journal object failed its integrity check.')
    const value = JSON.parse(bytes)
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Invalid parked journal object.')
    cache.set(id, value)
    ids?.set(value, id)
    return value
  }
  const steps = async (refs: ParkedIndex['journal']['undo']) => {
    const entries: JournalEntry[] = []
    for (const step of refs) {
      const row = details.parse(await object(step.details))
      const entry: JournalEntry = {
        ...row,
        input: row.input,
        before: await object(step.before),
        after: await object(step.after),
      }
      ids?.set(entry, step.details)
      entries.push(entry)
    }
    return entries
  }
  const journal = new Journal()
  journal.revision = index.journal.revision
  journal.undo = await steps(index.journal.undo)
  journal.redo = await steps(index.journal.redo)
  for (const s of index.journal.snapshots) {
    journal.snapshots.set(s.name, {...s, state: await object(s.state)})
  }
  return {meta: index.meta, state: index.state === null ? null : await object(index.state), journal}
}
