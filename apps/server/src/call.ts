// Writes a call the way it is typed: for the CLI, or as the MCP tool call. Errors, search hits and
// examples all go through here, so every suggested call can be pasted as it is.
import type {CliCommand} from '@exhuman/contracts'

export type Input = Readonly<Record<string, unknown>>
/** Who reads the text: a shell, or a client of `exh mcp`. */
export type Surface = 'cli' | 'mcp'

/** The session and the agent of a call, when it named them itself. */
export interface Who {
  readonly session?: string | undefined
  readonly agent?: string | undefined
}

export const kebab = (key: string) => key.replace(/[A-Z]/g, letter => '-' + letter.toLowerCase())

/** A shell word. `#`, spaces and braces need quotes. */
export const shellWord = (text: string) =>
  /^[\w@%+=:,./-]+$/.test(text) ? text : `'${text.replaceAll("'", String.raw`'\''`)}'`

const isRecord = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value)

const plain = (value: unknown): value is string | number | boolean => value !== null && typeof value !== 'object'

const wordOf = (value: unknown): string =>
  typeof value === 'string'
    ? value
    : Array.isArray(value) && value.every(plain)
      ? value.join(',')
      : (JSON.stringify(value) ?? '')

/** `exh body.set height=178 --pin waist` */
export function cliCall(
  def: Pick<CliCommand, 'name' | 'positional' | 'assignments' | 'fields'>,
  input: Input,
  who: Who = {},
) {
  const out = [
    'exh',
    ...(who.session ? ['--session', shellWord(who.session)] : []),
    ...(who.agent ? ['--as', shellWord(who.agent)] : []),
    def.name,
  ]
  const rest = {...input}
  for (const key of def.positional) {
    if (rest[key] === undefined) break
    out.push(shellWord(wordOf(rest[key])))
    delete rest[key]
  }
  const values = def.assignments === undefined ? undefined : rest[def.assignments]
  if (def.assignments !== undefined && isRecord(values)) {
    for (const [key, value] of Object.entries(values)) out.push(`${key}=${shellWord(wordOf(value))}`)
    delete rest[def.assignments]
  }
  for (const [key, value] of Object.entries(rest)) {
    if (value === undefined) continue
    if (typeof value === 'boolean') out.push(value ? `--${kebab(key)}` : `--no-${kebab(key)}`)
    else out.push(`--${kebab(key)}`, shellWord(wordOf(value)))
  }
  return out.join(' ')
}

/** `exh_call {"command":"body.set","input":{"height":178,"pin":["waist"]}}` */
export function mcpCall(
  def: Pick<CliCommand, 'name' | 'assignments' | 'fields'>,
  input: Input,
  {session, agent}: Who = {},
) {
  const {assignments} = def
  const values = assignments === undefined ? undefined : input[assignments]
  const names = new Set(def.fields.map(field => field.key))
  const flat = isRecord(values) && !Object.keys(values).some(key => names.has(key))
  const {[assignments ?? '']: _values, ...rest} = input
  const body = flat ? {...values, ...rest} : input
  return `exh_call ${JSON.stringify({command: def.name, ...(Object.keys(body).length ? {input: body} : {}), ...(session ? {session} : {}), ...(agent ? {agent} : {})})}`
}

export const callText = (surface: Surface, def: CliCommand, input: Input, who?: Who) =>
  surface === 'mcp' ? mcpCall(def, input, who) : cliCall(def, input, who)
