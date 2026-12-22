// Turns `exh <command> [positional...] [--flag value] [key=value]` into a command
// input object, using only the command's fields in the manifest.
import type {CliCommand, FieldInfo} from '@exhuman/contracts'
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

function coerce(field: FieldInfo, raw: string, command: string): unknown {
  const bad = (expected: string) =>
    new ExhError(
      'invalid_input',
      `--${field.key} expects ${expected}, got "${raw}".`,
      `See \`exh describe ${command}\`.`,
    )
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
      return raw
        .split(',')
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
  const positional = [...def.positional]
  const assign = def.assignments ? byKey.get(def.assignments) : undefined
  const set = (field: FieldInfo, value: unknown) => {
    if (field.kind === 'array' && Array.isArray(input[field.key]) && Array.isArray(value))
      (input[field.key] as unknown[]).push(...value)
    else input[field.key] = value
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
      const key = camel(flag)
      const field = byKey.get(key)
      if (!field) {
        const known = info.map(f => '--' + f.key).join(', ') || '(none)'
        throw new ExhError(
          'invalid_input',
          `Unknown option --${flag} for ${def.name}.`,
          `Options: ${known}. See \`exh ${def.name} --help\`.`,
        )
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
        if (inline === undefined)
          throw new ExhError('invalid_input', `--${flag} needs a value.`, `See \`exh ${def.name} --help\`.`)
      }
      set(field, coerce(field, inline, def.name))
      continue
    }
    const eq = arg.indexOf('=')
    if (assign && eq > 0 && /^[\w.\-:]+$/.test(arg.slice(0, eq))) {
      const record = (input[assign.key] ??= {}) as Record<string, unknown>
      record[arg.slice(0, eq)] = looseValue(arg.slice(eq + 1))
      continue
    }
    const key = positional.shift()
    if (!key)
      throw new ExhError(
        'invalid_input',
        `Unexpected argument "${arg}" for ${def.name}.`,
        `See \`exh ${def.name} --help\`.`,
      )
    const field = byKey.get(key)!
    set(field, coerce(field, arg, def.name))
  }
  return input
}
