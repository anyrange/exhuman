// The command catalogue (GET /v1/commands): names, summaries and JSON schemas.
import {api} from '../api/http.ts'
import type {CommandInfo} from '../api/types.ts'
import {useQuery} from './query.ts'

export function useCommands() {
  return useQuery<CommandInfo[]>('static|commands', 'static', api.commands)
}

/** Values of an enum field of a command's input schema (e.g. session.open preset). */
export function enumOf(commands: CommandInfo[] | undefined, command: string, field: string): string[] {
  const schema = commands?.find(c => c.name === command)?.inputSchema.properties?.[field]
  return (schema?.enum ?? schema?.anyOf?.flatMap(s => s.enum ?? []) ?? []).map(String)
}
