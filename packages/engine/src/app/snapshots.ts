// Undo snapshots that share what did not change, and a comparison that agrees with JSON.
//
// A snapshot is a copy of the live state. Given the snapshot before it, unchanged branches (imported
// meshes, painted maps) are the same objects in both, so a step costs only what it edited. Snapshots are
// therefore read-only: copy one (`structuredClone`) before making it the live state.

type Plain = Record<string, unknown>
type TypedArray = Float32Array | Float64Array | Int32Array | Uint32Array | Uint16Array | Int16Array | Uint8Array

const isObject = (value: unknown): value is object => typeof value === 'object' && value !== null
const plain = (value: object): value is Plain => {
  const proto: unknown = Object.getPrototypeOf(value)
  return proto === Object.prototype || proto === null
}
const typed = (value: unknown): value is TypedArray => ArrayBuffer.isView(value) && !(value instanceof DataView)

function sameBytes(a: TypedArray, b: TypedArray): boolean {
  if (a.byteLength !== b.byteLength) return false
  const words = a.byteOffset % 4 === 0 && b.byteOffset % 4 === 0 && a.byteLength % 4 === 0
  const view = (of: TypedArray) =>
    words
      ? new Int32Array(of.buffer, of.byteOffset, of.byteLength / 4)
      : new Uint8Array(of.buffer, of.byteOffset, of.byteLength)
  const x = view(a),
    y = view(b),
    n = x.length
  for (let i = 0; i < n; i++) if (x[i] !== y[i]) return false
  return true
}

function assign(target: Plain, key: string, value: unknown): void {
  if (key === '__proto__')
    Object.defineProperty(target, key, {value, enumerable: true, writable: true, configurable: true})
  else target[key] = value
}

function freezeList(live: readonly unknown[], prev: unknown): readonly unknown[] {
  const before: readonly unknown[] | null = Array.isArray(prev) && prev.length === live.length ? prev : null
  let out: unknown[] | null = before ? null : []
  for (let i = 0; i < live.length; i++) {
    const value = freeze(live[i], before?.[i])
    if (out) out[i] = value
    else if (before && !Object.is(value, before[i])) {
      out = before.slice(0, i)
      out[i] = value
    }
  }
  return out ?? before ?? []
}

function freezeRecord(live: Plain, prev: unknown): Plain {
  const keys = Object.keys(live)
  const base = isObject(prev) && !Array.isArray(prev) && plain(prev) ? prev : null
  const prevKeys = base ? Object.keys(base) : []
  let out: Plain | null = base && prevKeys.length === keys.length ? null : {}
  for (const [i, key] of keys.entries()) {
    const before = base && Object.hasOwn(base, key) ? base[key] : undefined
    const value = freeze(live[key], before)
    if (!out) {
      if (prevKeys[i] === key && Object.is(value, before)) continue
      out = {}
      for (const kept of keys.slice(0, i)) assign(out, kept, base?.[kept])
    }
    assign(out, key, value)
  }
  return out ?? base ?? {}
}

/** A copy of `live` that shares every branch equal to the same branch of `prev`. */
export function freeze<T>(live: T, prev?: unknown): T
export function freeze(live: unknown, prev?: unknown): unknown {
  if (!isObject(live)) return live
  if (Array.isArray(live)) return freezeList(live, prev)
  if (typed(live))
    return typed(prev) && prev.constructor === live.constructor && sameBytes(prev, live) ? prev : live.slice()
  return plain(live) ? freezeRecord(live, prev) : structuredClone(live)
}

const omitted = (value: unknown): boolean =>
  value === undefined || typeof value === 'function' || typeof value === 'symbol'
const entry = (value: unknown): unknown => (omitted(value) ? null : value)
/** Values whose JSON form is not their own keys. */
const custom = (value: unknown): boolean =>
  isObject(value) &&
  ((!plain(value) && !Array.isArray(value)) || ('toJSON' in value && typeof value.toJSON === 'function'))
const number = (value: unknown): unknown => (typeof value === 'number' && !Number.isFinite(value) ? null : value)

/** The same answer as comparing `JSON.stringify` of both, without writing either. */
export function sameValue(a: unknown, b: unknown): boolean {
  if (a === b) return true
  if (typed(a) && typed(b) && a.length === b.length) {
    for (let i = 0; i < a.length; i++)
      if (a[i] !== b[i] && (Number.isFinite(a[i]) || Number.isFinite(b[i]))) return false
    return true
  }
  if (custom(a) || custom(b)) return JSON.stringify(a) === JSON.stringify(b)
  if (typeof a === 'number' || typeof b === 'number') return number(a) === number(b)
  if (!isObject(a) || !isObject(b)) return false
  if (Array.isArray(a) || Array.isArray(b))
    return (
      Array.isArray(a) &&
      Array.isArray(b) &&
      a.length === b.length &&
      a.every((value, i) => sameValue(entry(value), entry(b[i])))
    )
  const x = a as Plain,
    y = b as Plain
  const keysA = Object.keys(x).filter(key => !omitted(x[key])),
    keysB = Object.keys(y).filter(key => !omitted(y[key]))
  return keysA.length === keysB.length && keysA.every((key, i) => key === keysB[i] && sameValue(x[key], y[key]))
}
