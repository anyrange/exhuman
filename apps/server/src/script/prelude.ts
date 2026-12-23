// The first code in the sandbox. It turns the list of commands into functions; everything it can reach
// outside is `call` and `log`. It is a string because it runs in the sandbox, not in Node.

/** The file name of this code in stack traces, so that errors are placed in the script instead. */
export const PRELUDE = 'exh:prelude'

export const prelude = `(functions, call, writeLog, args) => {
  'use strict'
  const {stringify} = JSON
  const nameOf = key => (key && !/^\\d+$/.test(key) ? key : 'The value')
  const pack = value =>
    stringify(value, (key, item) => {
      if (typeof item === 'number' && !Number.isFinite(item)) throw new TypeError(nameOf(key) + ' is ' + item + ', not a number')
      if (typeof item === 'function') throw new TypeError(nameOf(key) + ' is a function; commands take plain data')
      if (item instanceof Promise) throw new TypeError(nameOf(key) + ' is not there yet: write await before the command that gives it')
      return item
    })
  const guard = (target, path) =>
    new Proxy(target, {
      get(from, key) {
        if (typeof key !== 'string' || key in from || key === 'then' || key === 'toJSON') return from[key]
        throw new TypeError(path + '.' + key + ' does not exist')
      },
      set() {
        throw new TypeError(path + ' cannot be changed')
      },
    })
  // An answer read without await would be undefined, far from the mistake.
  const later = (command, promise) =>
    new Proxy(promise, {
      get(from, key) {
        const own = from[key]
        if (typeof own === 'function') return own.bind(from)
        if (typeof key !== 'string' || key in from || key === 'toJSON') return own
        throw new TypeError(command + ' answers later: write (await ' + command + '(...)).' + key)
      },
    })
  const root = {}
  const leaves = []
  for (const {command, path} of functions) {
    const fn = {[command]: (...given) => later(command, call(command, pack(given), new Error().stack))}[command]
    leaves.push([path, fn])
  }
  leaves.sort(([a], [b]) => a.length - b.length)
  for (const [path, fn] of leaves) {
    let at = root
    for (const part of path.slice(0, -1)) at = at[part] ??= {}
    at[path[path.length - 1]] = fn
  }
  const text = value => {
    if (typeof value === 'string') return value
    if (value instanceof Error) return String(value)
    return stringify(value) ?? String(value)
  }
  const log = (...values) => writeLog(values.map(text).join(' '))
  for (const key of Object.keys(root)) {
    const children = Object.keys(root[key])
    if (children.length || typeof root[key] !== 'function') root[key] = guard(root[key], key)
  }
  const define = (name, value) =>
    Object.defineProperty(globalThis, name, {value, writable: false, configurable: false, enumerable: true})
  for (const key of Object.keys(root)) if (key !== 'export') define(key, root[key])
  define('exh', guard(root, 'exh'))
  define('log', log)
  define('console', guard({log, info: log, warn: log, error: log, debug: log}, 'console'))
  define('args', args)
}`
