// `exh mcp`: a stdio MCP server. It lists four tools that reach every command (mcp-tools.ts), or with
// `--tools full` one for each common command. The names of either list work in both. Tool calls go to
// the same daemon as the CLI, so CLI and MCP share sessions.
import {readFile} from 'node:fs/promises'
import {Server} from '@modelcontextprotocol/sdk/server/index.js'
import {StdioServerTransport} from '@modelcontextprotocol/sdk/server/stdio.js'
import {
  CallToolRequestSchema,
  ListResourcesRequestSchema,
  ListToolsRequestSchema,
  ReadResourceRequestSchema,
} from '@modelcontextprotocol/sdk/types.js'
import {
  allCommands,
  findCommand,
  mcpToolCommand,
  personOnlyViolation,
  returnsImage,
  toolName,
  type AnyCommand,
} from '@exhuman/contracts'
import {briefText} from './brief.ts'
import {runRemote} from './client.ts'
import {runLocal} from './commands/local.ts'
import {ExhError, type ErrorBody} from './errors.ts'
import {guideText} from './guide.ts'
import {readableJson} from './json.ts'
import {commandNamed} from './manifest.ts'
import {INSTRUCTIONS, listTools} from './mcp-tools.ts'
import {explain, unknownCommand} from './mistakes.ts'
import {VERSION} from './version.ts'

type Content = {type: 'text'; text: string} | {type: 'image'; data: string; mimeType: string}
type Input = Record<string, unknown>
export interface ToolReply {
  content: Content[]
  isError?: boolean
}

/** Which character a call is about, and which agent makes it. */
interface Caller {
  session?: string | undefined
  agent?: string | undefined
  /** Runs a command. The daemon's own agents have one that does not leave its process. */
  remote?: Remote | undefined
}
export type Remote = (...call: Parameters<typeof runRemote>) => Promise<unknown>

const isRecord = (value: unknown): value is Input =>
  value !== null && typeof value === 'object' && !Array.isArray(value)

const text = (words: string): ToolReply => ({content: [{type: 'text', text: words}]})
const failure = (error: ErrorBody): ToolReply => ({
  isError: true,
  content: [{type: 'text', text: JSON.stringify({error})}],
})

/** A person accepts the publisher terms. Refused for the command itself and for any step of a run. */
function refuseTerms(def: AnyCommand, input: Input) {
  const steps = Array.isArray(input.commands) ? input.commands.filter(isRecord) : []
  const calls: ReadonlyArray<readonly [AnyCommand | undefined, unknown]> = [
    [def, input],
    ...steps.map(step => [commandFor(String(step.command)), step.input] as const),
  ]
  for (const [command, given] of calls) {
    const refused = command && personOnlyViolation(command, given)
    if (refused) throw new ExhError(refused.code, refused.message, refused.hint)
  }
}

/** At most this many pictures in one answer: a run of steps can render a dozen. */
const PICTURES = 4

/** The answer without PNGs, and the PNGs it carried, wherever in it they were. */
function takeImages(value: unknown, images: string[]): unknown {
  if (Array.isArray(value)) return value.map(item => takeImages(item, images))
  if (!isRecord(value)) return value
  const {imageBase64, ...rest} = value
  if (typeof imageBase64 === 'string') images.push(imageBase64)
  return Object.fromEntries(Object.entries(rest).map(([key, item]) => [key, takeImages(item, images)]))
}

/** The PNGs an answer names, for a run that reports files. */
const picturePaths = (value: unknown): string[] =>
  Array.isArray(value)
    ? value.flatMap(picturePaths)
    : isRecord(value)
      ? Object.entries(value).flatMap(([key, item]) =>
          key === 'path' && typeof item === 'string' && item.endsWith('.png') ? [item] : picturePaths(item),
        )
      : []

/** Run one command for MCP and shape the result as tool content. */
export async function callCommand(
  def: AnyCommand,
  input: Input,
  caller: Caller,
  named: Caller = {},
): Promise<ToolReply> {
  const {session, agent, remote = runRemote} = caller
  try {
    refuseTerms(def, input)
    const pictures = returnsImage(def) || def.name === 'run'
    const result =
      def.scope === 'local'
        ? await runLocal(def.name, input, {sessionName: session})
        : await remote(def.name, input, {session, cwd: process.cwd(), includeImage: pictures, client: 'mcp', agent})
    const images: string[] = []
    const data = takeImages(result, images)
    if (pictures && !images.length)
      for (const path of picturePaths(data).slice(0, PICTURES)) {
        const file = await readFile(path, 'base64').catch(() => undefined)
        if (file !== undefined) images.push(file)
      }
    return {
      content: [
        {type: 'text', text: briefText(data)},
        ...images.slice(0, PICTURES).map(image => ({type: 'image' as const, data: image, mimeType: 'image/png'})),
      ],
    }
  } catch (error) {
    return failure(explain(error, {surface: 'mcp', def: commandNamed(def.name), input, who: named, session}))
  }
}

/** The tools are named body_set, the commands body.set. Either name means the command. */
const commandFor = (name: string) =>
  findCommand(name) ?? allCommands.find(command => toolName(command.name) === toolName(name))

/** Text for the guide and for search; JSON schemas with `full`. */
async function guideReply(topic: unknown, full: unknown): Promise<ToolReply> {
  const wanted = typeof topic === 'string' ? topic : undefined
  const command = full === true && wanted ? commandFor(wanted) : undefined
  if (command) return text(readableJson(await runLocal('describe', {command: command.name})))
  return text(guideText(wanted, 'mcp'))
}

export async function handleTool(name: string, args: Input, defaults: Caller = {}): Promise<ToolReply> {
  const {session, agent, ...rest} = args
  // What the call says itself goes into a corrected call; the server's own defaults apply to that again.
  const named: Caller = {
    ...(typeof session === 'string' && session ? {session} : {}),
    ...(typeof agent === 'string' && agent ? {agent} : {}),
  }
  const caller: Caller = {...defaults, ...named}
  switch (name) {
    case 'exh_guide':
      return guideReply(rest.topic, rest.full)
    case 'exh_status': {
      const {status} = await import('./status.ts')
      return status(caller.session).then(
        answer => text(readableJson(answer)),
        error => failure(explain(error, {surface: 'mcp'})),
      )
    }
    case 'exh_run':
      return callCommand(findCommand('run')!, rest, caller, named)
    case 'exh_call':
    case 'invoke': {
      const wanted = typeof rest.command === 'string' ? rest.command : ''
      const input = isRecord(rest.input) ? rest.input : {}
      const def = commandFor(wanted)
      return def ? run(def, input, caller, named) : failure(unknownCommand(wanted, input, {surface: 'mcp', who: named}))
    }
    case 'describe':
      return callCommand(findCommand('describe')!, rest, caller, named)
    default: {
      const def = mcpToolCommand(name)
      return def
        ? callCommand(def, rest, caller, named)
        : failure(unknownCommand(name, rest, {surface: 'mcp', who: named}))
    }
  }
}

/** The commands that are texts for people read better as texts. */
function run(def: AnyCommand, input: Input, caller: Caller, named: Caller): Promise<ToolReply> {
  if (def.name === 'guide') return guideReply(input.list === true ? 'list' : input.topic, false)
  if (def.name === 'search') return guideReply(input.words, false)
  if (def.name === 'describe' && input.search === undefined) return guideReply(input.command ?? 'commands', input.full)
  return callCommand(def, input, caller, named)
}

export async function serveMcp(defaults: Caller, {full = false} = {}) {
  const server = new Server(
    {name: 'exhuman', version: VERSION},
    {capabilities: {tools: {}, resources: {}}, instructions: INSTRUCTIONS},
  )
  server.setRequestHandler(ListToolsRequestSchema, async () => ({
    tools: [...listTools(findCommand('run')!, full)],
  }))
  server.setRequestHandler(CallToolRequestSchema, async request => {
    return (await handleTool(
      request.params.name,
      (request.params.arguments ?? {}) as Record<string, unknown>,
      defaults,
    )) as any
  })
  server.setRequestHandler(ListResourcesRequestSchema, async () => ({
    resources: [{uri: 'exhuman://guide', name: 'exhuman agent guide', mimeType: 'text/markdown'}],
  }))
  server.setRequestHandler(ReadResourceRequestSchema, async request => {
    if (request.params.uri !== 'exhuman://guide') throw new Error(`Unknown resource ${request.params.uri}`)
    return {contents: [{uri: 'exhuman://guide', mimeType: 'text/markdown', text: guideText()}]}
  })
  await server.connect(new StdioServerTransport())
}
