// The four tools `exh mcp` lists: they reach every command, and cost a client little to know about.
// The schema of exh_run is the contract's own, shortened, so a new option of `run` appears by itself.
import {jsonSchema, mcpTools, toolAnnotations, type AnyCommand, type JsonSchema, type McpTool} from '@exhuman/contracts'
import {topicNames} from './guide.ts'

const isRecord = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value)

const SESSION = {type: 'string', description: 'Character to work on'}
const AGENT = {type: 'string', description: 'Your name, when several agents edit one session'}

/** The first sentence, without examples in brackets when it is still long. */
const shorter = (text: string) => {
  const sentence = text
    .replace(/,? e\.g\. [^.;]*/, '')
    .split(/(?<=[.;])\s/)[0]!
    .replace(/[.;]$/, '')
  const plain = sentence.length > 60 ? sentence.replace(/\s*\([^)]*\)/g, '') : sentence
  return plain.length > 90 ? plain.slice(0, 87).replace(/\s+\S*$/, '') + ' ...' : plain
}

/** What a client needs to fill a schema in. The daemon checks the rest and says what is wrong. */
function compact(schema: unknown): unknown {
  if (Array.isArray(schema)) return schema.map(compact)
  if (!isRecord(schema)) return schema
  const drop = new Set([
    '$defs',
    'title',
    'pattern',
    'minLength',
    'maxLength',
    'minItems',
    'maxItems',
    'default',
    'examples',
    'allOf',
  ])
  const out: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(schema)) {
    if (drop.has(key)) continue
    // Properties are named by their keys, which are not words of the schema language.
    if (key === 'properties' && isRecord(value))
      out[key] = Object.fromEntries(Object.entries(value).map(([name, property]) => [name, compact(property)]))
    else if (key === 'description' && typeof value === 'string') out[key] = shorter(value)
    else if (key === 'additionalProperties' && !isRecord(value)) continue
    else out[key] = compact(value)
  }
  return out
}

/** References are written out: a compact schema has no definitions. */
const inlined = (schema: JsonSchema): unknown => {
  const definitions = isRecord(schema.$defs) ? schema.$defs : {}
  const open = (value: unknown, depth: number): unknown => {
    if (Array.isArray(value)) return value.map(item => open(item, depth))
    if (!isRecord(value)) return value
    const name = typeof value.$ref === 'string' ? value.$ref.split('/').at(-1)! : undefined
    if (name !== undefined) {
      const {$ref: _, ...rest} = value
      return depth > 4 ? rest : {...(open(definitions[name], depth + 1) as object), ...rest}
    }
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, open(item, depth)]))
  }
  return open(schema, 0)
}

/** A description of `run` that is true of the contract it comes from. */
const runDescription = (run: AnyCommand, properties: Readonly<Record<string, unknown>>) =>
  [
    'script' in properties
      ? "Build or change a character with a script: every command is a function, body.set({waist: 64}); hair.set({style: 'lob'})."
      : 'Build or change a character with steps: {"command":"body.set","input":{"waist":64}}.',
    'One undo step; a mistake changes nothing.',
    'views' in properties
      ? 'Give views (front,three-quarter,face) and look at the picture that comes back.'
      : 'Then look: exh_call render.sheet.',
  ].join(' ')

export function compactTools(run: AnyCommand): ReadonlyArray<McpTool> {
  const schema = compact(inlined(jsonSchema(run.input))) as JsonSchema
  const properties = isRecord(schema.properties) ? schema.properties : {}
  return [
    {
      name: 'exh_run',
      description: runDescription(run, properties),
      inputSchema: {...schema, type: 'object', properties: {...properties, session: SESSION, agent: AGENT}},
      // It can write files the caller names, over ones that are there.
      annotations: {...toolAnnotations(run), readOnlyHint: false, destructiveHint: true, idempotentHint: false},
    },
    {
      name: 'exh_call',
      description:
        'Run one command, e.g. {"command":"render","input":{"view":"face"}}. Also session.open, undo, export, clothing.list. exh_guide knows their names and options.',
      inputSchema: {
        type: 'object',
        properties: {
          command: {type: 'string'},
          input: {type: 'object', additionalProperties: true},
          session: SESSION,
          agent: AGENT,
        },
        required: ['command'],
      },
      annotations: {readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: false},
    },
    {
      name: 'exh_guide',
      description: `Ids, ranges and examples. topic: one or several of ${topicNames().join(', ')} ("body,face,hair,clothing,pose,scene" in one call); a command (body.set); or plain words (leather jacket). Without it, the quick start.`,
      inputSchema: {
        type: 'object',
        properties: {topic: {type: 'string'}, full: {type: 'boolean', description: 'JSON schemas of the command'}},
      },
      annotations: {readOnlyHint: true, idempotentHint: true, openWorldHint: false},
    },
    {
      name: 'exh_status',
      description: 'Sessions, the current one, whether everything works, and what to do next.',
      inputSchema: {type: 'object', properties: {session: SESSION}},
      annotations: {readOnlyHint: true, idempotentHint: true, openWorldHint: false},
    },
  ]
}

export const INSTRUCTIONS = [
  'exhuman makes rigged 3D human characters.',
  'Work in a loop: exh_run, look at the picture, change what is wrong, run again. Pictures show what numbers do not.',
  'exh_guide has the real ids and ranges: do not guess them, and ask for all the topics you need in one call. exh_call runs any other command.',
  'Lengths are cm, colors #RRGGBB, most sliders -100..100. A session is one character: pass `session`.',
  'An error with `fix` holds the corrected call. Only a person can accept the terms of `exh setup`.',
].join('\n')

/** `--tools full`: a tool for each common command, as before. */
export const listTools = (run: AnyCommand, full: boolean) => (full ? mcpTools() : compactTools(run))
