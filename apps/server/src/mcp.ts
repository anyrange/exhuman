// `exh mcp`: a stdio MCP server whose tools are generated from the contracts.
// Common commands are direct tools (flagged `mcp: true`); the long
// tail is reachable through `describe` + `invoke`. Tool calls go to the same
// daemon as the CLI, so CLI and MCP share sessions.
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
  closestNames,
  fields,
  findCommand,
  mcpToolCommand,
  mcpTools,
  personOnlyViolation,
  returnsImage,
  toolName,
  unknownKeys,
  type AnyCommand,
} from '@exhuman/contracts'
import {runRemote} from './client.ts'
import {runLocal} from './commands/local.ts'
import {ExhError, toErrorBody} from './errors.ts'
import {guideText} from './guide.ts'
import {readableJson} from './json.ts'
import {VERSION} from './version.ts'

type Content = {type: 'text'; text: string} | {type: 'image'; data: string; mimeType: string}

/** Which character a call is about, and which agent makes it. */
interface Caller {
  session?: string | undefined
  agent?: string | undefined
}

/** Run one command for MCP and shape the result as tool content. */
export async function callCommand(
  def: AnyCommand,
  input: Record<string, unknown>,
  {session, agent}: Caller,
): Promise<{content: Content[]; isError?: boolean}> {
  try {
    const refused = personOnlyViolation(def, input)
    if (refused) throw new ExhError(refused.code, refused.message, refused.hint)
    const unknown = unknownKeys(def, input)
    if (unknown.length) {
      const names = fields(def).map(field => field.key)
      throw new ExhError(
        'invalid_input',
        `Unknown argument ${unknown.map(key => `"${key}"`).join(', ')} for ${def.name}.`,
        names.length ? `Arguments: ${names.join(', ')}.` : 'It takes no arguments.',
      )
    }
    const image = returnsImage(def)
    const result =
      def.scope === 'local'
        ? await runLocal(def.name, input, {sessionName: session})
        : await runRemote(def.name, input, {session, cwd: process.cwd(), includeImage: image, client: 'mcp', agent})
    const content: Content[] = []
    let data = result as Record<string, unknown>
    if (image && data && typeof data.imageBase64 === 'string') {
      const {imageBase64, ...rest} = data
      data = rest
      content.push({type: 'image', data: imageBase64 as string, mimeType: 'image/png'})
    }
    if (def.name === 'guide') content.unshift({type: 'text', text: (data as any).guide})
    else content.unshift({type: 'text', text: readableJson(data)})
    return {content}
  } catch (error) {
    return {isError: true, content: [{type: 'text', text: readableJson({error: toErrorBody(error)})}]}
  }
}

const describe = findCommand('describe')!

const suggestion = (name: string) => {
  const near = closestNames(
    name,
    allCommands.map(command => command.name),
  )
  return near.length
    ? `Did you mean ${near.map(other => `\`${other}\``).join(', ')}? Call it with \`invoke\`.`
    : undefined
}

export async function handleTool(name: string, args: Record<string, unknown>, defaults: Caller = {}) {
  const {session, agent, ...rest} = args
  const caller = {
    session: (typeof session === 'string' && session) || defaults.session,
    agent: (typeof agent === 'string' && agent) || defaults.agent,
  }
  if (name === 'describe') return callCommand(describe, rest, caller)
  if (name === 'invoke') {
    // The tools are named body_set, the commands body.set. Either name means the command.
    const wanted = String(rest.command)
    const def = findCommand(wanted) ?? allCommands.find(command => toolName(command.name) === toolName(wanted))
    if (!def) {
      return {
        isError: true,
        content: [
          {
            type: 'text' as const,
            text: JSON.stringify({
              error: toErrorBody(
                new ExhError(
                  'unknown_command',
                  `Unknown command "${rest.command}".`,
                  suggestion(String(rest.command)) ?? 'Call `describe` to list commands.',
                ),
              ),
            }),
          },
        ],
      }
    }
    return callCommand(def, (rest.input as Record<string, unknown>) ?? {}, caller)
  }
  const def = mcpToolCommand(name)
  if (!def) {
    return {
      isError: true,
      content: [
        {
          type: 'text' as const,
          text: JSON.stringify({
            error: toErrorBody(
              new ExhError(
                'unknown_command',
                `Unknown tool "${name}".`,
                suggestion(name) ?? 'List tools, or use `invoke`.',
              ),
            ),
          }),
        },
      ],
    }
  }
  return callCommand(def, rest, caller)
}

export async function serveMcp(defaults: Caller) {
  const server = new Server(
    {name: 'exhuman', version: VERSION},
    {capabilities: {tools: {}, resources: {}}, instructions: guideText()},
  )
  server.setRequestHandler(ListToolsRequestSchema, async () => ({tools: [...mcpTools()]}))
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
