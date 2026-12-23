// The tools of the agents inside exhuman: those of `exh mcp`, bound to the character of the conversation.
import {Tool, Toolkit} from '@anyrange/nest/effect'
import {
  allCommands,
  findCommand,
  toErrorBody,
  toolName,
  type AnyCommand,
  type CommandError,
  type JsonSchema,
} from '@exhuman/contracts'
import * as Cause from 'effect/Cause'
import * as Effect from 'effect/Effect'
import * as Exit from 'effect/Exit'
import type {StandardJSONSchemaV1, StandardSchemaV1} from 'effect/StandardSchema'
import {ExhError} from '../errors.ts'
import {handleTool, type Remote, type ToolReply} from '../mcp.ts'
import {compactTools} from '../mcp-tools.ts'
import type * as Desk from './Desk.ts'

export const TOOLKIT = 'exhuman'

type Input = Readonly<Record<string, unknown>>

const ABOUT_SESSIONS = ['session.open', 'session.close', 'session.reset', 'session.list']
const TEXTS = ['guide', 'search', 'describe']

/** Commands about other characters or this computer, and what is the person's own. */
const refused = ({name, group, scope}: AnyCommand) =>
  group === 'agent' ||
  group === 'daemon' ||
  ABOUT_SESSIONS.includes(name) ||
  (scope === 'local' && !TEXTS.includes(name))
const REFUSED = new Set(allCommands.filter(refused).map(({name}) => toolName(name)))
export const refusedToAgents = (command: string) => REFUSED.has(toolName(command))

/** A JSON Schema as Nest takes it. The command's contract checks the input, and says what is wrong. */
const asSchema = (schema: JsonSchema): StandardSchemaV1<Input> & StandardJSONSchemaV1<Input> => ({
  '~standard': {
    version: 1,
    vendor: 'exhuman',
    validate: value => ({value: value as Input}),
    jsonSchema: {input: () => ({...schema}), output: () => ({...schema})},
  },
})

/** Without `session` and `agent`: the conversation says which character it is, and who works on it. */
const bound = (schema: JsonSchema): JsonSchema => {
  const {session: _session, agent: _agent, ...properties} = (schema.properties ?? {}) as Input
  return {...schema, properties}
}

const answer = (reply: ToolReply) =>
  Tool.result(
    reply.content.map(part => (part.type === 'text' ? Tool.text(part.text) : Tool.image(part.data, part.mimeType))),
    {isError: reply.isError === true},
  )

/** `runRemote`, without leaving the daemon. */
const remoteAt =
  (desk: Desk.Desk['Service'], session: string, agent: string): Remote =>
  async (command, input) => {
    const exit = await Effect.runPromiseExit(desk.run({command, input, session, agent}))
    if (Exit.isSuccess(exit)) return exit.value
    const {code, message, hint, details} = toErrorBody(Cause.squash(exit.cause) as CommandError)
    throw new ExhError(code, message, hint, details)
  }

export const toolkit = (desk: Desk.Desk['Service']) =>
  Toolkit.make({
    name: TOOLKIT,
    description: 'Edit, look at and export the character of this conversation',
    tools: compactTools(findCommand('run')!)
      .filter(tool => tool.name !== 'exh_status')
      .map(tool =>
        Toolkit.tool({
          name: tool.name,
          description: tool.description,
          input: asSchema(bound(tool.inputSchema)),
          audience: 'agent',
          effect: tool.annotations.readOnlyHint === true ? 'read' : 'write',
          run: (input: Input, {scope}) => {
            if (scope.kind !== 'agent') return Effect.succeed('Only an agent at work on a character has this tool.')
            const {session: _session, agent: _agent, ...rest} = input
            if (tool.name === 'exh_call' && refusedToAgents(String(rest.command))) {
              const no = `${String(rest.command)} is for the person at the computer, not for you.`
              return Effect.succeed(Tool.result([Tool.text(no)], {isError: true}))
            }
            const {project: session, agent} = scope
            return Effect.map(
              Effect.promise(() => handleTool(tool.name, rest, {session, remote: remoteAt(desk, session, agent)})),
              answer,
            )
          },
        }),
      ),
  })
