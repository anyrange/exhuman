// `exh mcp`: a stdio MCP server whose tools are generated from the command spec.
// Common commands are direct tools (flagged `mcp: true` in their spec); the long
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
import {VERSION, runLocal} from './cli.ts'
import {runRemote} from './client.ts'
import {ExhError, toErrorBody} from './errors.ts'
import {guideText} from './guide.ts'
import {commandMap, commands} from './registry.ts'
import {jsonSchema, type AnyCommand} from './spec.ts'

export const toolName = (command: string) => command.replace(/[.-]/g, '_')

const SESSION_PROPERTY = {
  type: 'string',
  description: 'Session name (default: the server --session, EXH_SESSION or "default")',
}

export interface McpTool {
  name: string
  title?: string
  description: string
  inputSchema: Record<string, unknown>
  annotations: Record<string, unknown>
}

function withSession(schema: Record<string, unknown>): Record<string, unknown> {
  const properties = {...(schema.properties as Record<string, unknown> | undefined), session: SESSION_PROPERTY}
  return {...schema, type: 'object', properties}
}

function describeForTool(def: AnyCommand): string {
  const parts = [def.summary]
  if (def.description) parts.push(def.description)
  if (!def.readOnly && def.scope === 'session') parts.push('Journaled: undoable, returns {changed, diff, revision}.')
  if (def.name === 'render' || def.name === 'render.sheet') parts.push('Returns the PNG inline and its path.')
  return parts.join('\n\n')
}

/** The MCP tool catalogue, derived from the command spec. */
export function mcpTools(): McpTool[] {
  const tools: McpTool[] = []
  for (const def of commands) {
    if (!def.mcp) continue
    const schema = jsonSchema(def.input, 'input')
    tools.push({
      name: toolName(def.name),
      title: def.name,
      description: describeForTool(def),
      inputSchema: def.scope === 'local' ? schema : withSession(schema),
      annotations: {
        readOnlyHint: def.readOnly,
        destructiveHint: false,
        idempotentHint: def.readOnly,
        openWorldHint: false,
      },
    })
  }
  tools.push({
    name: 'describe',
    title: 'describe',
    description:
      'List every exhuman command (name, summary) or, with `command`, its arguments, JSON schemas and examples. Use `search` to filter. Commands without a direct tool are called with `invoke`.',
    inputSchema: {
      type: 'object',
      properties: {
        command: {type: 'string', description: 'Command name, e.g. hair.groom'},
        search: {type: 'string', description: 'Case-insensitive text to match in names and summaries'},
      },
    },
    annotations: {readOnlyHint: true, openWorldHint: false},
  })
  tools.push({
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
      },
      required: ['command'],
    },
    annotations: {readOnlyHint: false, destructiveHint: false, openWorldHint: false},
  })
  return tools
}

const toolMap = () => new Map(commands.filter(c => c.mcp).map(c => [toolName(c.name), c]))

type Content = {type: 'text'; text: string} | {type: 'image'; data: string; mimeType: string}

/** Run one command for MCP and shape the result as tool content. */
export async function callCommand(
  def: AnyCommand,
  input: Record<string, unknown>,
  session: string | undefined,
): Promise<{content: Content[]; isError?: boolean}> {
  try {
    if (def.name === 'setup' && input.acceptTerms) {
      throw new ExhError(
        'terms_required',
        'Only the person using this computer can accept the publisher terms.',
        'Ask them to run `exh setup` in a terminal, read the terms and run `exh setup --accept-terms`. `setup` with {"check":true} reports status.',
      )
    }
    const image = def.name === 'render' || def.name === 'render.sheet'
    const result =
      def.scope === 'local'
        ? await runLocal(def, input, {session, json: true, compact: false, help: false, version: false})
        : await runRemote(def.name, input, {session, cwd: process.cwd(), includeImage: image, client: 'mcp'})
    const content: Content[] = []
    let data = result as Record<string, unknown>
    if (image && data && typeof data.imageBase64 === 'string') {
      const {imageBase64, ...rest} = data
      data = rest
      content.push({type: 'image', data: imageBase64 as string, mimeType: 'image/png'})
    }
    if (def.name === 'guide') content.unshift({type: 'text', text: (data as any).guide})
    else content.unshift({type: 'text', text: JSON.stringify(data, null, 2)})
    return {content}
  } catch (error) {
    return {isError: true, content: [{type: 'text', text: JSON.stringify({error: toErrorBody(error)}, null, 2)}]}
  }
}

export async function handleTool(name: string, args: Record<string, unknown>, defaultSession?: string) {
  const {session: requested, ...rest} = args
  const session = (typeof requested === 'string' && requested) || defaultSession
  if (name === 'describe') return callCommand(commandMap.get('describe')!, rest, session)
  if (name === 'invoke') {
    const def = commandMap.get(String(rest.command))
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
                  'Call `describe` to list commands.',
                ),
              ),
            }),
          },
        ],
      }
    }
    return callCommand(def, (rest.input as Record<string, unknown>) ?? {}, session)
  }
  const def = toolMap().get(name)
  if (!def) {
    return {
      isError: true,
      content: [
        {
          type: 'text' as const,
          text: JSON.stringify({
            error: toErrorBody(
              new ExhError('unknown_command', `Unknown tool "${name}".`, 'List tools, or use `invoke`.'),
            ),
          }),
        },
      ],
    }
  }
  return callCommand(def, rest, session)
}

export async function serveMcp({session}: {session?: string | undefined}) {
  const defaultSession = session || process.env.EXH_SESSION || undefined
  const server = new Server(
    {name: 'exhuman', version: VERSION},
    {capabilities: {tools: {}, resources: {}}, instructions: guideText()},
  )
  server.setRequestHandler(ListToolsRequestSchema, async () => ({tools: mcpTools()}))
  server.setRequestHandler(CallToolRequestSchema, async request => {
    return (await handleTool(
      request.params.name,
      (request.params.arguments ?? {}) as Record<string, unknown>,
      defaultSession,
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
