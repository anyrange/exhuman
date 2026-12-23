// `exh`: the exhuman command line. JSON on stdout when piped (short, brief.ts) or with --json (in full),
// readable text on a TTY. Errors are {error:{code,message,hint,fix}} + exit code 1/2.
import type {CliCommand} from '@exhuman/contracts'
import {parseCommandArgs, splitGlobals, type Globals} from './argv.ts'
import {briefText} from './brief.ts'
import {ExhError, type ErrorBody} from './errors.ts'
import {commandLines, describeText} from './help.ts'
import {readableJson} from './json.ts'
import {commands, resolveCommand} from './manifest.ts'
import {VERSION} from './version.ts'

function print(value: unknown, globals: Globals) {
  if (globals.json || globals.compact) {
    process.stdout.write((globals.compact ? JSON.stringify(value) : readableJson(value)) + '\n')
    return
  }
  if (!process.stdout.isTTY) {
    process.stdout.write(briefText(value) + '\n')
    return
  }
  process.stdout.write(human(value) + '\n')
}

/** A compact YAML-like rendering for people. */
export function human(value: unknown, indent = ''): string {
  if (value === null || value === undefined) return `${value}`
  if (typeof value !== 'object') return String(value)
  if (Array.isArray(value)) {
    if (!value.length) return '[]'
    if (value.every(v => v === null || typeof v !== 'object')) return value.join(', ')
    return value.map(v => `${indent}- ${human(v, indent + '  ').trimStart()}`).join('\n')
  }
  const lines: string[] = []
  for (const [key, v] of Object.entries(value as Record<string, unknown>)) {
    if (v && typeof v === 'object' && !(Array.isArray(v) && v.every(x => x === null || typeof x !== 'object'))) {
      lines.push(`${indent}${key}:`)
      lines.push(human(v, indent + '  '))
    } else lines.push(`${indent}${key}: ${human(v, indent)}`)
  }
  return lines.join('\n')
}

/** One screen: how a line is written and the commands by group. `exh describe` has a line on each. */
function usage(): string {
  const groups = new Map<string, string[]>()
  for (const {group, name} of commands) groups.set(group, [...(groups.get(group) ?? []), name])
  return [
    `exh ${VERSION}: 3D human characters from the command line`,
    '',
    'exh [--session NAME] [--as AGENT] [--json] <command> [args] [--option value] [key=value ...]',
    '',
    'exh guide                quick start; exh guide <topic> for one part of a character',
    'exh search <words>       the call for plain words, e.g. leather jacket',
    'exh describe [command]   one line per command, or the options and ranges of one',
    'exh <command> --help     everything about one command',
    'exh mcp [--tools full]   MCP server on stdio',
    '',
    ...[...groups].map(([group, names]) => `${group.padEnd(10)} ${names.join(', ')}`),
    '',
    '--session or EXH_SESSION picks the character, --as or EXH_AGENT names your steps when several agents edit it.',
    'In a pipe the answer is JSON. --json is the full form, which scripts should ask for.',
  ].join('\n')
}

/** `exh <command> --help` */
export const commandHelp = (def: CliCommand) => describeText(def, true)

async function confirmTerms(): Promise<boolean> {
  const [{createInterface}, {termsText}] = await Promise.all([import('node:readline/promises'), import('./setup.ts')])
  process.stderr.write((await termsText()) + '\n\n')
  if (!process.stdin.isTTY || !process.stderr.isTTY) return false
  const rl = createInterface({input: process.stdin, output: process.stderr})
  const answer = await rl.question('Type "yes" to accept these terms and download: ')
  rl.close()
  return answer.trim().toLowerCase() === 'yes'
}

/** What the line named itself. The environment names the rest again when a corrected call runs. */
const whoOf = ({session, agent}: Globals) => ({
  session: session === process.env.EXH_SESSION ? undefined : session,
  agent: agent === process.env.EXH_AGENT ? undefined : agent,
})

/** The commands whose answer is text. The words after them need no quotes. */
const TEXT_COMMANDS = new Set(['guide', 'search', 'describe'])

async function readable(name: string, input: Record<string, unknown>): Promise<string> {
  if (name === 'search') return (await import('./search.ts')).searchText(String(input.words ?? ''))
  if (name === 'guide') return (await import('./guide.ts')).guideText(input.list ? 'list' : (input.topic as string))
  if (input.command === undefined)
    return input.search === undefined ? commandLines() : (await import('./search.ts')).searchText(String(input.search))
  const [first = '', second] = String(input.command).split(' ')
  const target = resolveCommand(first, second)
  if (target) return describeText(target.command)
  const {unknownCommand} = await import('./mistakes.ts')
  const {code, message} = unknownCommand(String(input.command), [], {surface: 'cli'})
  throw new ExhError(code, message, 'exh search <plain words>')
}

export async function main(argv: string[]): Promise<number> {
  const {globals, rest} = splitGlobals(argv)
  if (globals.version) {
    print({version: VERSION}, globals)
    return 0
  }
  const first = rest[0]
  if (!first || first === 'help') {
    if (first === 'help' && rest[1]) {
      const target = resolveCommand(rest[1], rest[2])
      if (target) {
        process.stdout.write(commandHelp(target.command) + '\n')
        return 0
      }
    }
    process.stdout.write(usage() + '\n')
    return 0
  }
  if (first === 'mcp') {
    const {serveMcp} = await import('./mcp.ts')
    const tools = rest.includes('--tools') ? rest[rest.indexOf('--tools') + 1] : undefined
    const full = tools === 'full' || rest.includes('--tools=full')
    await serveMcp({session: globals.session, agent: globals.agent}, {full})
    return -1 // keep running
  }
  let def: CliCommand | undefined
  let input: Record<string, unknown> = {}
  try {
    const resolved = resolveCommand(first, rest[1])
    if (!resolved) {
      const {unknownCommand} = await import('./mistakes.ts')
      return fail(unknownCommand(first, rest.slice(1), {surface: 'cli', who: whoOf(globals)}), globals)
    }
    def = resolved.command
    let args = rest.slice(resolved.words)
    if (globals.help) {
      process.stdout.write(commandHelp(def) + '\n')
      return 0
    }
    if (TEXT_COMMANDS.has(def.name)) {
      const flags = args.filter(arg => arg.startsWith('--') && arg !== '--')
      const words = args.filter(arg => !arg.startsWith('--'))
      // `--search <text>` is an option with a value; plain words are one value.
      if (words.length > 1 && flags.every(flag => ['--list', '--full'].includes(flag)))
        args = [words.join(' '), ...flags]
    }
    input = parseCommandArgs(def, args)
    if (def.name === 'run') input = await runInput(input)
    if (def.name === 'setup' && !input.check && !input.acceptTerms) {
      if (await confirmTerms()) input.acceptTerms = true
      else
        throw new ExhError(
          'terms_required',
          'Setup needs your acceptance of the publisher terms printed above.',
          'Re-run with --accept-terms to accept them.',
        )
    }
    if (def.name === 'setup' && input.acceptTerms)
      process.stderr.write((await (await import('./setup.ts')).termsText()).split('\n\nFirst lines')[0] + '\n\n')
    if (TEXT_COMMANDS.has(def.name) && !globals.json && !input.full) {
      process.stdout.write((await readable(def.name, input)) + '\n')
      return 0
    }
    const result =
      def.scope === 'local'
        ? await (await import('./commands/local.ts')).runLocal(def.name, input, {sessionName: globals.session})
        : await (
            await import('./client.ts')
          ).runRemote(def.name, input, {session: globals.session, agent: globals.agent})
    print(result, globals)
    return 0
  } catch (error) {
    const {explain} = await import('./mistakes.ts')
    const call = {surface: 'cli', def, input, who: whoOf(globals), session: globals.session} as const
    return fail(explain(error, call, globals.json), globals)
  }
}

/** `exh run`: a script stays a path that the daemon reads; steps, and what comes from stdin, are read here. */
async function runInput({file, ...input}: Record<string, unknown>): Promise<Record<string, unknown>> {
  if (typeof file !== 'string' || /\.[cm]?js$/.test(file)) return {...(file === undefined ? {} : {file}), ...input}
  const text = file === '-' ? await readStdin() : await (await import('node:fs/promises')).readFile(file, 'utf8')
  let steps: unknown
  try {
    steps = JSON.parse(text)
  } catch (error) {
    if (file.endsWith('.json')) throw error
    return {script: text, ...input}
  }
  return {commands: Array.isArray(steps) ? steps : (steps as {commands?: unknown} | null)?.commands, ...input}
}

/** One line in a pipe, a few on a terminal. */
function fail(body: ErrorBody, globals: Globals): number {
  if (globals.json || !process.stdout.isTTY) process.stdout.write(JSON.stringify({error: body}) + '\n')
  else {
    const notes = [body.hint && `hint: ${body.hint}`, body.fix && `fix: ${body.fix}`].filter(Boolean)
    process.stderr.write([`error [${body.code}]: ${body.message}`, ...notes].join('\n') + '\n')
  }
  return body.code === 'invalid_input' || body.code === 'unknown_command' ? 2 : 1
}

async function readStdin(): Promise<string> {
  const chunks: Buffer[] = []
  for await (const chunk of process.stdin) chunks.push(chunk as Buffer)
  return Buffer.concat(chunks).toString('utf8')
}
