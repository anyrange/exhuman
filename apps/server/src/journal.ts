// Per-session history. Pure data structures (no browser), so they are unit
// tested without assets. The editor state is plain JSON (`ctx.snapshot()`,
// ~20 KB), which makes full before/after copies the simplest exact journal:
// undo, redo and snapshot restore all hand a stored state back to the editor's
// own restore path, and equality is checked on the canonical JSON.
import {createHash} from 'node:crypto'

export type State = Record<string, unknown>

export interface JournalEntry {
  revision: number
  command: string
  input: unknown
  before: State
  after: State
  changed: string[]
  at: string
  /** Who sent the command: cli, mcp, web, api... */
  client?: string | undefined
  /** Consecutive steps with the same key merge into one undo step (one slider drag). */
  coalesce?: string | undefined
  /** The revision of the step this one takes back (see `Journal.planTravel`). */
  reverts?: number | undefined
}

export interface RecordMeta {
  client?: string | undefined
  coalesce?: string | undefined
  reverts?: number | undefined
}

export interface Snapshot {
  name: string
  revision: number
  state: State
  hash: string
  at: string
  note?: string | undefined
}

/** JSON with object keys sorted, so equal states serialize identically. */
export function canonical(value: unknown): string {
  return JSON.stringify(value, (_key, v) => {
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      return Object.fromEntries(
        Object.keys(v)
          .sort()
          .map(k => [k, v[k]]),
      )
    }
    return v
  })
}

export function stateHash(state: unknown): string {
  return createHash('sha256').update(canonical(state)).digest('hex').slice(0, 16)
}

function isObject(v: unknown): v is Record<string, unknown> {
  return !!v && typeof v === 'object' && !Array.isArray(v)
}

const written = (value: unknown) => value !== undefined && typeof value !== 'function' && typeof value !== 'symbol'

/**
 * Whether two states have the same canonical JSON, without writing it. Every edit compares the whole
 * character several times, and a drag makes many edits a second.
 */
export function sameState(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true
  if (Array.isArray(a) && Array.isArray(b)) {
    if (a.length !== b.length) return false
    for (let i = 0; i < a.length; i++) {
      if (!sameState(written(a[i]) ? a[i] : null, written(b[i]) ? b[i] : null)) return false
    }
    return true
  }
  if (!isObject(a) || !isObject(b)) return JSON.stringify(a) === JSON.stringify(b)
  if (typeof a.toJSON === 'function' || typeof b.toJSON === 'function') return canonical(a) === canonical(b)
  for (const key in a) if (written(a[key]) !== written(b[key]) || !sameState(a[key], b[key])) return false
  for (const key in b) if (written(b[key]) && !written(a[key])) return false
  return true
}

/** Paths that differ between two states, reported down to `depth` levels. */
export function diffPaths(a: unknown, b: unknown, depth = 3, prefix = ''): string[] {
  if (sameState(a, b)) return []
  if (depth <= 0 || !isObject(a) || !isObject(b)) return [prefix || '$']
  const keys = [...new Set([...Object.keys(a), ...Object.keys(b)])].sort()
  const out: string[] = []
  for (const key of keys) {
    const path = prefix ? `${prefix}.${key}` : key
    if (!(key in a) || !(key in b)) {
      out.push(path)
      continue
    }
    out.push(...diffPaths(a[key], b[key], depth - 1, path))
  }
  return out
}

/** A list of named things, such as the garments of an outfit. */
const named = (value: unknown): value is {name: string}[] =>
  Array.isArray(value) && value.length > 0 && value.every(item => isObject(item) && typeof item.name === 'string')

/** A compact, value-level description of a change for command summaries. */
export function diffValues(
  a: unknown,
  b: unknown,
  depth = 4,
  prefix = '',
  limit = 40,
): {path: string; from: unknown; to: unknown}[] {
  const out: {path: string; from: unknown; to: unknown}[] = []
  const small = (v: unknown) => {
    const text = JSON.stringify(v)
    return text === undefined || text.length <= 80
      ? v
      : `<${Array.isArray(v) ? 'array' : typeof v} ${text.length} chars>`
  }
  const walk = (x: unknown, y: unknown, d: number, path: string) => {
    if (out.length >= limit || sameState(x, y)) return
    if (named(x) && named(y)) {
      const [from, to] = [x, y].map(list => list.map(item => item.name))
      if (!sameState(from, to)) out.push({path, from, to})
      // The same pieces: say what changed on them.
      else for (const [i, item] of x.entries()) walk(item, y[i], 5, `${path}.${i}`)
      return
    }
    if (d <= 0 || !isObject(x) || !isObject(y)) {
      out.push({path: path || '$', from: small(x) ?? null, to: small(y) ?? null})
      return
    }
    for (const key of [...new Set([...Object.keys(x), ...Object.keys(y)])].sort()) {
      walk(x[key], y[key], d - 1, path ? `${path}.${key}` : key)
    }
  }
  walk(a, b, depth, prefix)
  return out
}

type Path = readonly (string | number)[]

/** Every value that differs. Lists are compared item by item only when their length is the same. */
function leafChanges(a: unknown, b: unknown, path: Path = []): {path: Path; from: unknown; to: unknown}[] {
  if (canonical(a) === canonical(b)) return []
  if (isObject(a) && isObject(b))
    return [...new Set([...Object.keys(a), ...Object.keys(b)])].flatMap(key =>
      leafChanges(a[key], b[key], [...path, key]),
    )
  if (Array.isArray(a) && Array.isArray(b) && a.length === b.length)
    return a.flatMap((item, i) => leafChanges(item, b[i], [...path, i]))
  return [{path, from: a, to: b}]
}

/** Whether one of two paths holds the other. */
const overlaps =
  (a: Path) =>
  (b: Path): boolean =>
    a.slice(0, b.length).every((key, i) => key === b[i])

/**
 * `state` with the change of one step taken back and everything else kept, or null when a value the
 * step set is no longer what it set.
 */
export function without(state: State, entry: Pick<JournalEntry, 'before' | 'after'>): State | null {
  const next = structuredClone(state)
  for (const {path, from, to} of leafChanges(entry.before, entry.after)) {
    const key = path.at(-1)
    let parent: any = next
    for (const part of path.slice(0, -1)) parent = parent?.[part]
    if (key === undefined || parent === null || typeof parent !== 'object' || !sameState(parent[key], to)) return null
    if (from === undefined) delete parent[key]
    else parent[key] = structuredClone(from)
  }
  return next
}

export class Journal {
  undo: JournalEntry[] = []
  redo: JournalEntry[] = []
  revision = 0
  snapshots = new Map<string, Snapshot>()
  limit: number

  constructor(limit = 200) {
    this.limit = limit
  }

  /**
   * Record a completed mutation. Returns null when nothing changed. With
   * `meta.coalesce`, a step that directly follows a step with the same key (and
   * nothing was undone in between) is merged into it, so a whole slider drag is
   * one undo step. The returned entry then describes only this step
   * (`before` → `after`) and has `merged: true`.
   */
  record(
    command: string,
    input: unknown,
    before: State,
    after: State,
    meta: RecordMeta = {},
  ): (JournalEntry & {merged?: boolean}) | null {
    const changed = diffPaths(before, after)
    if (!changed.length) return null
    const at = new Date().toISOString()
    const top = this.undo.at(-1)
    if (meta.coalesce && top?.coalesce === meta.coalesce && !this.redo.length && sameState(top.after, before)) {
      this.revision += 1
      const merged = {...top, after, input, revision: this.revision, at, changed: diffPaths(top.before, after)}
      // A drag that ends where it started leaves no step behind.
      if (!merged.changed.length) this.undo.pop()
      else this.undo[this.undo.length - 1] = merged
      return {...merged, before, changed, merged: true}
    }
    this.revision += 1
    const entry: JournalEntry = {revision: this.revision, command, input, before, after, changed, at}
    if (meta.client) entry.client = meta.client
    if (meta.coalesce) entry.coalesce = meta.coalesce
    if (meta.reverts !== undefined) entry.reverts = meta.reverts
    this.undo.push(entry)
    if (this.undo.length > this.limit) this.undo.shift()
    this.redo.length = 0
    return entry
  }

  /** The character at a revision, or null when the history no longer holds it. `now` is how it is drawn. */
  stateAt(revision: number, now: State): State | null {
    if (revision === this.revision) return now
    const steps = [...this.undo, ...this.redo],
      own = steps.find(step => step.revision === revision)
    // Taking back the first step gives a revision of its own, but the state is the one before that step.
    return own?.after ?? steps.find(step => step.revision === revision + 1)?.before ?? null
  }

  /** Pop the last step; the caller restores `entry.before`. */
  takeUndo(): JournalEntry | null {
    const entry = this.undo.pop() ?? null
    if (entry) {
      this.redo.push(entry)
      this.revision += 1
    }
    return entry
  }

  takeRedo(): JournalEntry | null {
    const entry = this.redo.pop() ?? null
    if (entry) {
      this.undo.push(entry)
      this.revision += 1
    }
    return entry
  }

  /**
   * The step that `client` alone would take back (or bring back) next. Several agents can edit one
   * character, so this leaves the shared stacks alone: the caller restores `without(state, step)` and
   * records it as a step that `reverts` this one.
   */
  ownStep(direction: 'undo' | 'redo', client: string): JournalEntry | null {
    const reverted = new Set<number>()
    for (const entry of this.undo.toReversed()) {
      // A step that was itself taken back no longer takes anything back.
      const live = !reverted.has(entry.revision)
      if (live && entry.reverts !== undefined) reverted.add(entry.reverts)
      if (!live || entry.client !== client) continue
      if (entry.command === 'redo') continue
      if (entry.command === 'undo') {
        if (direction === 'redo') return entry
      } else return direction === 'undo' ? entry : null
    }
    return null
  }

  /** The latest step after `entry` that also changed something `entry` changed. */
  laterStepOn(entry: JournalEntry): JournalEntry | null {
    const mine = leafChanges(entry.before, entry.after).map(change => change.path)
    const later = this.undo.slice(this.undo.indexOf(entry) + 1)
    return (
      later.findLast(other => leafChanges(other.before, other.after).some(({path}) => mine.some(overlaps(path)))) ??
      null
    )
  }

  /** Put an entry back where it came from when restoring it failed. */
  revertUndo(entry: JournalEntry) {
    if (this.redo.at(-1) === entry) {
      this.redo.pop()
      this.undo.push(entry)
      this.revision -= 1
    }
  }

  revertRedo(entry: JournalEntry) {
    if (this.undo.at(-1) === entry) {
      this.undo.pop()
      this.redo.push(entry)
      this.revision -= 1
    }
  }

  snapshot(name: string, state: State, note?: string): Snapshot {
    const snap: Snapshot = {
      name,
      revision: this.revision,
      state: structuredClone(state),
      hash: stateHash(state),
      at: new Date().toISOString(),
    }
    if (note) snap.note = note
    this.snapshots.set(name, snap)
    return snap
  }

  clear() {
    this.undo = []
    this.redo = []
  }

  history(limit = 20) {
    const row = (e: JournalEntry) => ({
      revision: e.revision,
      command: e.command,
      client: e.client ?? null,
      ...(e.reverts !== undefined ? {reverts: e.reverts} : {}),
      input: prune(e.input, 2, 8),
      changed: e.changed.slice(0, 12),
      at: e.at,
    })
    return {
      revision: this.revision,
      undo: this.undo.slice(-limit).reverse().map(row),
      redo: this.redo.slice(-limit).reverse().map(row),
    }
  }

  toJSON() {
    return {revision: this.revision, undo: this.undo, redo: this.redo, snapshots: [...this.snapshots.values()]}
  }

  static fromJSON(data: any, limit = 200): Journal {
    const journal = new Journal(limit)
    if (!data) return journal
    journal.revision = Number(data.revision) || 0
    journal.undo = Array.isArray(data.undo) ? data.undo : []
    journal.redo = Array.isArray(data.redo) ? data.redo : []
    for (const snap of Array.isArray(data.snapshots) ? data.snapshots : []) journal.snapshots.set(snap.name, snap)
    return journal
  }
}

/** A top-level section of the state, such as `look`; empty when the document has none. */
export const section = (state: State, key: string): Record<string, any> => {
  const value = state[key]
  return isObject(value) ? value : {}
}

/** Read a dotted path ("look.hairColor", "wardrobe.items.0.name") from a JSON value. */
export function readPath(value: unknown, path: string | undefined): unknown {
  if (!path || path === '$' || path === '.') return value
  let current: any = value
  for (const part of path.split('.').filter(Boolean)) {
    if (current == null || typeof current !== 'object') return undefined
    current = Array.isArray(current) ? current[Number(part)] : current[part]
  }
  return current
}

/** Truncate a JSON value for display: deep objects become key lists, long arrays are cut. */
export function prune(value: unknown, depth: number, arrayLimit = 50): unknown {
  if (Array.isArray(value)) {
    if (depth <= 0) return `<array ${value.length}>`
    const items = value.slice(0, arrayLimit).map(v => prune(v, depth - 1, arrayLimit))
    if (value.length > arrayLimit) items.push(`<+${value.length - arrayLimit} more>`)
    return items
  }
  if (isObject(value)) {
    if (depth <= 0) return `<object ${Object.keys(value).length} keys>`
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, prune(v, depth - 1, arrayLimit)]))
  }
  if (typeof value === 'string' && value.length > 400) return value.slice(0, 200) + `…<${value.length} chars>`
  return value
}
