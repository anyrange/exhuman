import * as Effect from 'effect/Effect'
import * as Predicate from 'effect/Predicate'
import * as Schema from 'effect/Schema'
import * as SchemaAST from 'effect/SchemaAST'
import * as SchemaIssue from 'effect/SchemaIssue'
import {CommandExample, CommandExecutor, CommandGroup, CommandScope, type AnyCommand} from './command.ts'
import {allCommands} from './commands/index.ts'
import {InvalidInput, TermsRequired} from './errors.ts'

export type JsonSchema = {readonly [key: string]: unknown}

const isEmptyStruct = (ast: SchemaAST.AST) =>
  SchemaAST.isObjects(ast) && ast.propertySignatures.length === 0 && ast.indexSignatures.length === 0

export const jsonSchema = (schema: Schema.Top): JsonSchema => {
  const document = Schema.toJsonSchemaDocument(schema)
  const {not: _anyValue, ...annotations} = document.schema
  const root = isEmptyStruct(schema.ast) ? {...annotations, type: 'object', properties: {}} : document.schema
  const definitions = Object.keys(document.definitions)
  return definitions.length > 0 ? {...root, $defs: document.definitions} : {...root}
}

export const FieldKind = Schema.Literals([
  'string',
  'number',
  'boolean',
  'enum',
  'array',
  'record',
  'object',
  'unknown',
])
export type FieldKind = typeof FieldKind.Type

export interface FieldInfo {
  readonly key: string
  readonly kind: FieldKind
  readonly optional: boolean
  readonly description?: string
  readonly defaultValue?: unknown
  readonly values?: ReadonlyArray<string>
  readonly item?: FieldKind
  /** The range of the number, or of every number in the list or record. */
  readonly min?: number
  readonly max?: number
  /** Takes a #RRGGBB color. */
  readonly color?: true
}

const asSchema = (value: unknown): JsonSchema | undefined =>
  Predicate.isObject(value) && !Array.isArray(value) ? (value as JsonSchema) : undefined

const asArray = (value: unknown): ReadonlyArray<unknown> => (Array.isArray(value) ? value : [])

const enumValues = (schema: JsonSchema): ReadonlyArray<unknown> | undefined => {
  if (Array.isArray(schema.enum)) return schema.enum
  if ('const' in schema) return [schema.const]
  return undefined
}

export const kindOf = (schema: JsonSchema | undefined): FieldKind => {
  if (schema === undefined) return 'unknown'
  if (enumValues(schema) !== undefined) return 'enum'
  const members = [...asArray(schema.anyOf), ...asArray(schema.oneOf)].map(asSchema)
  if (members.length > 0) {
    const kinds = new Set(members.map(kindOf))
    const [only] = kinds
    return kinds.size === 1 && only !== undefined ? only : 'unknown'
  }
  switch (schema.type) {
    case 'string':
      return 'string'
    case 'number':
    case 'integer':
      return 'number'
    case 'boolean':
      return 'boolean'
    case 'array':
      return 'array'
    case 'object':
      // A record of anything has no `additionalProperties` to describe.
      return schema.properties === undefined && schema.additionalProperties !== false ? 'record' : 'object'
    default:
      return 'unknown'
  }
}

const itemSchema = (schema: JsonSchema): JsonSchema | undefined => {
  const items = asSchema(schema.items)
  if (items !== undefined) return items
  const prefix = asArray(schema.prefixItems).map(asSchema)
  const kinds = new Set(prefix.map(kindOf))
  return kinds.size === 1 ? prefix[0] : undefined
}

const membersOf = (schema: JsonSchema): ReadonlyArray<JsonSchema> => {
  const members = [...asArray(schema.anyOf), ...asArray(schema.oneOf)].map(asSchema)
  return members.length > 0 ? members.filter(member => member !== undefined) : [schema]
}

/** The numbers a field takes. A whole number without a range has the limits of its type, which say nothing. */
const rangeOf = (schema: JsonSchema): {min?: number; max?: number} => {
  const values = [asSchema(schema.additionalProperties), itemSchema(schema), schema].find(
    candidate => candidate !== undefined && membersOf(candidate).some(member => kindOf(member) === 'number'),
  )
  const number = values && membersOf(values).find(member => kindOf(member) === 'number')
  const {minimum, maximum} = number ?? {}
  return {
    ...(Predicate.isNumber(minimum) && minimum > Number.MIN_SAFE_INTEGER ? {min: minimum} : {}),
    ...(Predicate.isNumber(maximum) && maximum < Number.MAX_SAFE_INTEGER ? {max: maximum} : {}),
  }
}

const HEX = '^#[0-9a-fA-F]{6}$'

export const fieldsOf = (schema: Schema.Top): ReadonlyArray<FieldInfo> => {
  const root = jsonSchema(schema)
  const properties = asSchema(root.properties) ?? {}
  const required = new Set(asArray(root.required))
  return Object.entries(properties).map(([key, value]) => {
    const field = asSchema(value) ?? {}
    const kind = kindOf(field)
    const description = Predicate.isString(field.description) ? field.description : undefined
    const values = kind === 'enum' ? (enumValues(field) ?? []).map(String) : undefined
    const item = kind === 'array' ? kindOf(itemSchema(field)) : undefined
    return {
      key,
      kind,
      optional: !required.has(key),
      ...(description !== undefined ? {description} : {}),
      ...('default' in field ? {defaultValue: field.default} : {}),
      ...(values !== undefined ? {values} : {}),
      ...(item !== undefined ? {item} : {}),
      ...rangeOf(field),
      ...(membersOf(field).some(member => member.pattern === HEX) ? {color: true as const} : {}),
    }
  })
}

export const fields = (command: AnyCommand): ReadonlyArray<FieldInfo> => fieldsOf(command.input)

/** What the CLI needs to parse and document a command, as plain JSON (apps/server/src/commands.json). */
export interface CliCommand {
  readonly name: string
  readonly group: CommandGroup
  readonly summary: string
  readonly description?: string
  readonly scope: CommandScope
  readonly readOnly: boolean
  readonly positional: ReadonlyArray<string>
  readonly assignments?: string
  readonly examples: ReadonlyArray<CommandExample>
  readonly fields: ReadonlyArray<FieldInfo>
}

export const cliCommand = (command: AnyCommand): CliCommand => ({
  name: command.name,
  group: command.group,
  summary: command.summary,
  ...(command.description !== undefined ? {description: command.description} : {}),
  scope: command.scope,
  readOnly: command.readOnly,
  positional: command.positional,
  ...(command.assignments !== undefined ? {assignments: command.assignments} : {}),
  examples: command.examples,
  fields: fields(command),
})

export const cliExample = (example: CommandExample) => ({
  cli: `exh ${example.cli}`,
  ...(example.input !== undefined ? {input: example.input} : {}),
  ...(example.note !== undefined ? {note: example.note} : {}),
})

const JOURNAL_NOTE = 'Journaled: undo/redo, atomic in `run` batches, returns {changed, diff, revision}.'

export const describeCommand = (command: AnyCommand, verbose = true): Record<string, unknown> => {
  const out: Record<string, unknown> = {
    name: command.name,
    group: command.group,
    summary: command.summary,
    scope: command.scope,
    readOnly: command.readOnly,
  }
  if (!verbose) return out
  if (command.description !== undefined) out.description = command.description
  out.arguments = fields(command).map(field => ({
    name: field.key,
    type:
      field.kind === 'enum'
        ? (field.values ?? []).join('|')
        : field.kind === 'array'
          ? `${field.item ?? 'unknown'}[]`
          : field.kind,
    required: !field.optional,
    default: field.defaultValue,
    description: field.description,
  }))
  if (command.positional.length > 0) out.positional = command.positional
  if (command.assignments !== undefined) {
    out.assignments = `bare key=value arguments fill "${command.assignments}"`
  }
  out.inputSchema = jsonSchema(command.input)
  out.outputSchema = jsonSchema(command.output)
  if (command.examples.length > 0) out.examples = command.examples.map(cliExample)
  if (command.notices.length > 0) out.notices = command.notices
  if (!command.readOnly && command.scope === 'session') out.journal = JOURNAL_NOTE
  return out
}

export const searchCommands = (search: string | undefined): ReadonlyArray<AnyCommand> => {
  const needle = search?.toLowerCase()
  return allCommands.filter(
    command =>
      needle === undefined ||
      `${command.name} ${command.summary} ${command.description ?? ''}`.toLowerCase().includes(needle),
  )
}

export const JsonSchemaObject = Schema.Record(Schema.String, Schema.Unknown)

export const CommandDescriptor = Schema.Struct({
  name: Schema.String,
  group: CommandGroup,
  summary: Schema.String,
  description: Schema.optionalKey(Schema.String),
  scope: CommandScope,
  runsIn: CommandExecutor,
  readOnly: Schema.Boolean,
  journaled: Schema.Boolean,
  batchable: Schema.Boolean,
  mcp: Schema.Boolean,
  positional: Schema.Array(Schema.String),
  assignments: Schema.NullOr(Schema.String),
  personOnly: Schema.Array(Schema.String),
  examples: Schema.Array(CommandExample),
  notices: Schema.Array(Schema.String),
  inputSchema: JsonSchemaObject,
  outputSchema: JsonSchemaObject,
})
export type CommandDescriptor = typeof CommandDescriptor.Type

export const commandDescriptor = (command: AnyCommand): CommandDescriptor => ({
  name: command.name,
  group: command.group,
  summary: command.summary,
  ...(command.description !== undefined ? {description: command.description} : {}),
  scope: command.scope,
  runsIn: command.runsIn,
  readOnly: command.readOnly,
  journaled: command.journaled,
  batchable: command.batchable,
  mcp: command.mcp,
  positional: command.positional,
  assignments: command.assignments ?? null,
  personOnly: command.personOnly,
  examples: command.examples.map(example => ({
    cli: `exh ${example.cli}`,
    ...(example.input !== undefined ? {input: example.input} : {}),
  })),
  notices: command.notices,
  inputSchema: jsonSchema(command.input),
  outputSchema: jsonSchema(command.output),
})

export const McpTool = Schema.Struct({
  name: Schema.String,
  title: Schema.optionalKey(Schema.String),
  description: Schema.String,
  inputSchema: JsonSchemaObject,
  annotations: Schema.Struct({
    readOnlyHint: Schema.Boolean,
    destructiveHint: Schema.optionalKey(Schema.Boolean),
    idempotentHint: Schema.optionalKey(Schema.Boolean),
    openWorldHint: Schema.Boolean,
  }),
})
export type McpTool = typeof McpTool.Type

export const toolName = (command: string) => command.replace(/[.-]/g, '_')

const SESSION_PROPERTY = {
  type: 'string',
  description: 'Session name (default: the server --session or EXH_SESSION)',
}

const AGENT_PROPERTY = {
  type: 'string',
  description: 'Your name, when several agents edit one session: undo and redo then stay on your own steps',
}

const IMAGE_COMMANDS: ReadonlySet<string> = new Set([
  'render',
  'render.sheet',
  'render.frames',
  'render.compare',
  'render.diff',
  'face.compare',
  'run',
])

export const returnsImage = (command: AnyCommand) => IMAGE_COMMANDS.has(command.name)

const callSchema = (command: AnyCommand, schema: JsonSchema): JsonSchema => ({
  ...schema,
  type: 'object',
  properties: {
    ...asSchema(schema.properties),
    session: SESSION_PROPERTY,
    ...(command.scope === 'session' && !command.readOnly ? {agent: AGENT_PROPERTY} : {}),
  },
})

/**
 * What a client may assume of a call. A command that leaves the character alone can still write a file the
 * caller names, over one that is there, or delete a snapshot or a session, so `readOnly` alone does not answer it.
 */
export const toolAnnotations = (command: AnyCommand): McpTool['annotations'] => {
  const {fields: input} = command.input as unknown as {readonly fields: Readonly<Record<string, unknown>>}
  const writesFile = 'out' in input || command.name === 'session.save'
  const deletes = 'forget' in input || 'replace' in input || command.name.endsWith('.delete')
  const readOnly = command.readOnly && !writesFile && !deletes && command.name !== 'snapshot.create'
  return {
    readOnlyHint: readOnly,
    destructiveHint: writesFile || deletes,
    idempotentHint: readOnly,
    openWorldHint: false,
  }
}

const toolDescription = (command: AnyCommand) => {
  const parts = [command.summary]
  if (command.description !== undefined) parts.push(command.description)
  if (!command.readOnly && command.scope === 'session') {
    parts.push('Journaled: undoable, returns {changed, diff, revision}.')
  }
  if (returnsImage(command)) parts.push('Returns the PNG inline and its path.')
  return parts.join('\n\n')
}

export const mcpTools = (): ReadonlyArray<McpTool> => [
  ...allCommands
    .filter(command => command.mcp)
    .map((command): McpTool => {
      const schema = jsonSchema(command.input)
      return {
        name: toolName(command.name),
        title: command.name,
        description: toolDescription(command),
        inputSchema: command.scope === 'local' ? schema : callSchema(command, schema),
        annotations: toolAnnotations(command),
      }
    }),
  {
    name: 'describe',
    title: 'describe',
    description:
      'List every exhuman command (name, summary) or, with `command`, its arguments, JSON schemas and examples. Use `search` to filter. Commands without a direct tool are called with `invoke`.',
    inputSchema: {
      type: 'object',
      properties: {
        command: {type: 'string', description: 'Command name, e.g. hair.groom'},
        search: {
          type: 'string',
          description: 'Case-insensitive text to match in names and summaries',
        },
      },
    },
    annotations: {readOnlyHint: true, openWorldHint: false},
  },
  {
    name: 'invoke',
    title: 'invoke',
    description:
      'Run any exhuman command by name (see `describe`), e.g. {"command":"hair.groom","input":{"values":{"length":0.8}}}. Same results and errors as the CLI.',
    inputSchema: {
      type: 'object',
      properties: {
        command: {type: 'string', description: 'Command name from `describe`'},
        input: {
          type: 'object',
          description: 'Command input (JSON object matching its inputSchema)',
          additionalProperties: true,
        },
        session: SESSION_PROPERTY,
        agent: AGENT_PROPERTY,
      },
      required: ['command'],
    },
    annotations: {readOnlyHint: false, destructiveHint: true, openWorldHint: false},
  },
]

export const mcpToolCommand = (tool: string): AnyCommand | undefined =>
  allCommands.find(command => command.mcp && toolName(command.name) === tool)

const issueFormatter = SchemaIssue.makeFormatterStandardSchemaV1()

export const inputIssues = (issue: SchemaIssue.Issue) =>
  issueFormatter(issue).issues.map(entry => ({
    path:
      entry.path === undefined || entry.path.length === 0
        ? '(input)'
        : entry.path
            .map(segment => (Predicate.isObject(segment) && 'key' in segment ? segment.key : segment))
            .map(segment => (Predicate.isSymbol(segment) ? segment.toString() : String(segment)))
            .join('.'),
    message: entry.message,
  }))

const known = new WeakMap<AnyCommand, ReadonlyMap<string, FieldInfo>>()
const fieldMap = (command: AnyCommand): ReadonlyMap<string, FieldInfo> => {
  let map = known.get(command)
  if (map === undefined) known.set(command, (map = new Map(fields(command).map(field => [field.key, field]))))
  return map
}

/** Arguments that the command does not have and that `foldInput` cannot place. */
export const unknownKeys = (command: AnyCommand, input: unknown): ReadonlyArray<string> =>
  Predicate.isObject(input) && command.assignments === undefined
    ? Object.keys(input).filter(key => !fieldMap(command).has(key))
    : []

/**
 * JSON callers get the short cuts of the CLI: `{"height": 178}` for `{"values": {"height": 178}}` where
 * bare key=value arguments fill a record, and `"front,left"` for a list of names.
 */
export const foldInput = (command: AnyCommand, input: unknown): unknown => {
  if (!Predicate.isObject(input) || Array.isArray(input)) return input
  const map = fieldMap(command)
  const out: Record<string, unknown> = {}
  const loose: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(input)) {
    const field = map.get(key)
    if (field === undefined && command.assignments !== undefined) loose[key] = value
    else if (field?.kind === 'array' && field.item === 'string' && Predicate.isString(value))
      out[key] = value.split(',').map(name => name.trim())
    else out[key] = value
  }
  if (command.assignments === undefined || Object.keys(loose).length === 0) return out
  const given = out[command.assignments]
  if (given !== undefined && (!Predicate.isObject(given) || Array.isArray(given))) return input
  return {...out, [command.assignments]: {...loose, ...(given as object | undefined)}}
}

export const decodeCommandInput = (command: AnyCommand, input: unknown) =>
  Schema.decodeUnknownEffect(command.input)(foldInput(command, input ?? {}), {errors: 'all'}).pipe(
    Effect.mapError(
      error =>
        new InvalidInput({
          reason: `Invalid input for ${command.name}.`,
          command: command.name,
          issues: inputIssues(error.issue),
          hint: `See \`exh describe ${command.name}\`.`,
        }),
    ),
  )

export const runsInDaemon = (command: AnyCommand) => command.runsIn !== 'cli'

export const personOnlyViolation = (command: AnyCommand, input: unknown): TermsRequired | undefined =>
  command.personOnly.some(key => Predicate.hasProperty(input, key) && Boolean(input[key]))
    ? new TermsRequired({
        requestedBy: 'agent',
        hint: 'Ask them to run `exh setup` in a terminal, read the terms and run `exh setup --accept-terms`. `setup` with {"check":true} reports status.',
      })
    : undefined
