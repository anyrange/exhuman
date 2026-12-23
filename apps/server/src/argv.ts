// Turns `exh <command> [positional...] [--flag value] [key=value]` into a command
// input object, using only the command's fields in the manifest.
import type {CliCommand, FieldInfo} from '@exhuman/contracts'
import {kebab} from './call.ts'
import {controlTable} from './catalog.ts'
import {ExhError} from './errors.ts'

export interface Globals {
  session?: string | undefined
  /** The agent's name, from --as or EXH_AGENT. */
  agent?: string | undefined
  json: boolean
  help: boolean
  version: boolean
  compact: boolean
}

/** Something in the arguments that is not a value of an option of the command. */
export interface ArgProblem {
  readonly kind: 'unknown' | 'value' | 'missing' | 'extra'
  /** The option as an input key, or the word that has no place. */
  readonly key: string
  readonly raw?: string | undefined
  readonly text: string
}

/** Every problem of a line, and the input as far as it could be read, for mistakes.ts to correct. */
export class ArgumentError extends ExhError {
  readonly input: Record<string, unknown>
  readonly problems: ReadonlyArray<ArgProblem>

  constructor(command: string, input: Record<string, unknown>, problems: ReadonlyArray<ArgProblem>) {
    super('invalid_input', `${command}: ${problems.map(({text}) => text).join('; ')}`, `exh describe ${command}`)
    this.input = input
    this.problems = problems
  }
}

/** A value that does not fit the kind of its option. */
class BadValue extends Error {}

const camel = (flag: string) => flag.replace(/-([a-z0-9])/g, (_, c: string) => c.toUpperCase())

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    return undefined
  }
}

/** Interpret a bare CLI token as JSON when it clearly is, else a number or string. */
export function looseValue(text: string): unknown {
  if (/^-?\d+(\.\d+)?(e-?\d+)?$/i.test(text)) return Number(text)
  if (text === 'true') return true
  if (text === 'false') return false
  if (text === 'null') return null
  if (/^[[{"]/.test(text)) {
    const value = parseJson(text)
    if (value !== undefined) return value
  }
  return text
}

function coerce(field: FieldInfo, raw: string): unknown {
  const bad = (expected: string) => new BadValue(`${kebab(field.key)} "${raw}" is not ${expected}`)
  switch (field.kind) {
    case 'number': {
      const n = Number(raw)
      if (raw.trim() === '' || !Number.isFinite(n)) throw bad('a number')
      return n
    }
    case 'boolean':
      if (['true', '1', 'yes', 'on'].includes(raw)) return true
      if (['false', '0', 'no', 'off'].includes(raw)) return false
      throw bad('true or false')
    case 'array': {
      if (raw.startsWith('[')) {
        const value = parseJson(raw)
        if (!Array.isArray(value)) throw bad('a JSON array or comma-separated list')
        return value
      }
      // The commas in `sheet.png@0,0,0.25,1` belong to the picture.
      return (raw.match(/(?:@[\d.]+(?:,[\d.]+){3}|[^,])+/g) ?? [])
        .map(s => s.trim())
        .filter(Boolean)
        .map(s =>
          field.item === 'number' ? Number(s) : field.item === 'string' || field.item === 'enum' ? s : looseValue(s),
        )
    }
    case 'record':
    case 'object': {
      const value = parseJson(raw)
      if (value === undefined || typeof value !== 'object') throw bad('a JSON object')
      return value
    }
    case 'unknown':
      return looseValue(raw)
    default:
      return raw
  }
}

export function splitGlobals(argv: string[]): {globals: Globals; rest: string[]} {
  const globals: Globals = {
    json: false,
    help: false,
    version: false,
    compact: false,
    session: process.env.EXH_SESSION || undefined,
    agent: process.env.EXH_AGENT || undefined,
  }
  const rest: string[] = []
  let commandSeen = false
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!
    if (arg === '--session' || arg === '-s') {
      globals.session = argv[++i]
      continue
    }
    if (arg.startsWith('--session=')) {
      globals.session = arg.slice(10)
      continue
    }
    if (arg === '--as') {
      globals.agent = argv[++i]
      continue
    }
    if (arg.startsWith('--as=')) {
      globals.agent = arg.slice(5)
      continue
    }
    if (arg === '--json') {
      globals.json = true
      continue
    }
    if (arg === '--compact') {
      globals.compact = true
      continue
    }
    if (arg === '--help' || arg === '-h') {
      globals.help = true
      continue
    }
    if (!commandSeen && (arg === '--version' || arg === '-v')) {
      globals.version = true
      continue
    }
    if (!arg.startsWith('-')) commandSeen = true
    rest.push(arg)
  }
  return {globals, rest}
}

export function parseCommandArgs(def: CliCommand, args: string[]): Record<string, unknown> {
  const info = def.fields
  const byKey = new Map(info.map(f => [f.key, f]))
  const input: Record<string, unknown> = {}
  const problems: ArgProblem[] = []
  const positional = [...def.positional]
  const assign = def.assignments ? byKey.get(def.assignments) : undefined
  const set = (field: FieldInfo, value: unknown) => {
    if (field.kind === 'array' && Array.isArray(input[field.key]) && Array.isArray(value))
      (input[field.key] as unknown[]).push(...value)
    else input[field.key] = value
  }
  // What was given by its place and by its name: `session.open hero.exhuman --name hero` would lose the file.
  const given = new Map<string, {place?: string; flag?: string}>()
  const read = (field: FieldInfo, raw: string, how: 'place' | 'flag' = 'flag') => {
    const words = {...given.get(field.key), [how]: raw}
    given.set(field.key, words)
    if (field.kind !== 'array' && words.place !== undefined && words.flag !== undefined && words.place !== words.flag) {
      const text = `"${words.place}" is read as --${field.key}, which is also given as "${words.flag}"`
      const path = field.key !== 'path' && byKey.has('path') && /\.\w+$/.test(words.place) ? '; a file is --path' : ''
      problems.push({kind: 'extra', key: words.place, text: text + path})
      return
    }
    try {
      set(field, coerce(field, raw))
    } catch (error) {
      if (!(error instanceof BadValue)) throw error
      problems.push({kind: 'value', key: field.key, raw, text: error.message})
    }
  }
  for (let i = 0; i < args.length; i++) {
    const arg = args[i]!
    if (arg.startsWith('--') && arg.length > 2) {
      let [flag, inline] = arg.slice(2).split(/=(.*)/s, 2) as [string, string | undefined]
      let negate = false
      if (flag.startsWith('no-') && !byKey.has(camel(flag))) {
        negate = true
        flag = flag.slice(3)
      }
      const field = byKey.get(camel(flag))
      if (!field) {
        // The word after it is its value, unless that is the next option.
        const next = args[i + 1]
        if (inline === undefined && next !== undefined && !next.startsWith('--')) inline = args[++i]
        problems.push({kind: 'unknown', key: flag, raw: inline, text: `no option --${flag}`})
        continue
      }
      if (field.kind === 'boolean' && inline === undefined) {
        const next = args[i + 1]
        if (next !== undefined && /^(true|false|yes|no|on|off|1|0)$/.test(next)) {
          inline = next
          i++
        } else {
          set(field, !negate)
          continue
        }
      }
      if (inline === undefined) {
        inline = args[++i]
        if (inline === undefined) {
          problems.push({kind: 'missing', key: field.key, text: `--${flag} needs a value`})
          break
        }
      }
      read(field, inline)
      continue
    }
    const eq = arg.indexOf('=')
    if (eq > 0 && /^[\w.\-:]+$/.test(arg.slice(0, eq))) {
      const key = arg.slice(0, eq)
      const option = byKey.get(camel(key))
      // `mood=softbox` means --mood, unless the settings of the command have that name too.
      if (assign && (!option || option === assign || controlTable(def.name).some(control => control.key === key))) {
        const record = (input[assign.key] ??= {}) as Record<string, unknown>
        record[key] = looseValue(arg.slice(eq + 1))
        continue
      }
      // `streaks=40` where the command has --streaks. A text with "=" in it is still a text.
      if (option) {
        read(option, arg.slice(eq + 1))
        continue
      }
    }
    // A list at the end takes all the words that are left.
    const [key] = positional
    if (positional.length > 1 || (key && byKey.get(key)!.kind !== 'array')) positional.shift()
    if (key) read(byKey.get(key)!, arg, 'place')
    else problems.push({kind: 'extra', key: arg, text: `"${arg}" has no place in this command`})
  }
  if (problems.length) throw new ArgumentError(def.name, input, problems)
  return input
}
