// The command list the CLI parses and documents itself from: commands.json, generated from the
// contracts by `vp run commands:generate`. Loading the contracts here would double the CLI's start-up time.
import type {CliCommand} from '@exhuman/contracts'
import manifest from './commands.json' with {type: 'json'}

export const commands = manifest as unknown as ReadonlyArray<CliCommand>

const byName = new Map(commands.map(command => [command.name, command]))

export const commandNamed = (name: string) => byName.get(name)

/** Find the command a line starts with, written with a dot (`daemon.status`) or a space (`daemon status`). */
export function resolveCommand(first: string, second?: string) {
  const exact = byName.get(first)
  if (exact) return {command: exact, words: 1}
  const spaced = second === undefined ? undefined : byName.get(`${first}.${second}`)
  return spaced && {command: spaced, words: 2}
}
