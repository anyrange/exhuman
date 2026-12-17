// "Copy as CLI" and "copy as MCP call" for any command + input: the same call an
// agent would make. Mirrors apps/server/src/argv.ts (positional args, key=value
// assignments, --kebab-case flags) and apps/server/src/mcp.ts (tool names).
import type {CommandInfo} from '../api/types.ts'

const SAFE = /^[\w@%+=:,./-][\w@%+=:,./#-]*$/

export function shellQuote(text: string): string {
  if (text !== '' && SAFE.test(text)) return text
  return `'${text.replace(/'/g, `'\\''`)}'`
}

const kebab = (key: string) => key.replace(/[A-Z]/g, c => '-' + c.toLowerCase())

function scalar(value: unknown): string {
  return typeof value === 'string' ? value : JSON.stringify(value)
}

function flagValue(value: unknown): string {
  if (Array.isArray(value) && value.every(v => typeof v === 'number' || (typeof v === 'string' && !v.includes(','))))
    return value.join(',')
  return scalar(value)
}

export function toCli(
  info: Pick<CommandInfo, 'name' | 'positional' | 'assignments' | 'scope'>,
  input: Record<string, unknown>,
  session?: string,
): string {
  const parts = ['exh']
  if (session && info.scope === 'session') parts.push('--session', shellQuote(session))
  parts.push(info.name)
  const rest = {...input}
  // Positionals are only usable while they are given in order.
  for (const key of info.positional) {
    const value = rest[key]
    if (value === undefined || (typeof value === 'object' && value !== null && !Array.isArray(value))) break
    parts.push(shellQuote(flagValue(value)))
    delete rest[key]
  }
  if (info.assignments) {
    const record = rest[info.assignments]
    if (
      record &&
      typeof record === 'object' &&
      !Array.isArray(record) &&
      Object.values(record).every(v => v === null || typeof v !== 'object')
    ) {
      for (const [k, v] of Object.entries(record)) parts.push(shellQuote(`${k}=${scalar(v)}`))
      delete rest[info.assignments]
    }
  }
  for (const [key, value] of Object.entries(rest)) {
    if (value === undefined) continue
    if (value === true) {
      parts.push(`--${kebab(key)}`)
      continue
    }
    if (value === false) {
      parts.push(`--no-${kebab(key)}`)
      continue
    }
    parts.push(`--${kebab(key)}`, shellQuote(flagValue(value)))
  }
  return parts.join(' ')
}

export const toolName = (command: string) => command.replace(/[.-]/g, '_')

/** The MCP tools/call payload: a direct tool when the command has one, else `invoke`. */
export function toMcp(
  info: Pick<CommandInfo, 'name' | 'mcp' | 'scope'>,
  input: Record<string, unknown>,
  session?: string,
) {
  const withSession = session && info.scope === 'session' ? {session} : {}
  if (info.mcp) return {name: toolName(info.name), arguments: {...input, ...withSession}}
  return {name: 'invoke', arguments: {command: info.name, input, ...withSession}}
}
