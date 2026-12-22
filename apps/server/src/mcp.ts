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
  findCommand,
  mcpToolCommand,
  mcpTools,
  personOnlyViolation,
  returnsImage,
  type AnyCommand,
} from '@exhuman/contracts'
import {runRemote} from './client.ts'
import {runLocal} from './commands/local.ts'
import {ExhError, toErrorBody} from './errors.ts'
import {guideText} from './guide.ts'
import {VERSION} from './version.ts'

type Content = {type: 'text'; text: string} | {type: 'image'; data: string; mimeType: string}

/** Run one command for MCP and shape the result as tool content. */
export async function callCommand(
  def: AnyCommand,
  input: Record<string, unknown>,
  session: string | undefined,
): Promise<{content: Content[]; isError?: boolean}> {
  try {
    const refused = personOnlyViolation(def, input)
    if (refused) throw new ExhError(refused.code, refused.message, refused.hint)
    const image = returnsImage(def)
    const result =
      def.scope === 'local'
        ? await runLocal(def.name, input, {sessionName: session})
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

const describe = findCommand('describe')!

export async function handleTool(name: string, args: Record<string, unknown>, defaultSession?: string) {
  const {session: requested, ...rest} = args
  const session = (typeof requested === 'string' && requested) || defaultSession
  if (name === 'describe') return callCommand(describe, rest, session)
  if (name === 'invoke') {
    const def = findCommand(String(rest.command))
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
  const def = mcpToolCommand(name)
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
  server.setRequestHandler(ListToolsRequestSchema, async () => ({tools: [...mcpTools()]}))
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
