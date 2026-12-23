// `exh`: the exhuman command line. JSON on stdout when piped (or --json),
// readable text on a TTY. Errors are {error:{code,message,hint}} + exit code 1/2.
import type {CliCommand} from '@exhuman/contracts'
import {parseCommandArgs, splitGlobals, type Globals} from './argv.ts'
import {ExhError, toErrorBody} from './errors.ts'
import {readableJson} from './json.ts'
import {commands, resolveCommand} from './manifest.ts'
import {VERSION} from './version.ts'

function print(value: unknown, globals: Globals) {
  const json = globals.json || !process.stdout.isTTY
  if (json) {
    process.stdout.write((globals.compact ? JSON.stringify(value) : readableJson(value)) + '\n')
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

function usage(): string {
  const groups = new Map<string, CliCommand[]>()
  for (const c of commands) {
    if (!groups.has(c.group)) groups.set(c.group, [])
    groups.get(c.group)!.push(c)
  }
  const width = Math.max(...commands.map(c => c.name.length)) + 2
  const out = [
    `exh ${VERSION} — headless MetaHuman-style character editing for agents (exhuman, a fork of Humanoit)`,
    '',
    'Usage: exh [--session NAME] [--as AGENT] [--json] <command> [args] [--option value] [key=value ...]',
    '       exh <command> --help      exh describe <command>      exh guide',
    '       exh mcp [--session NAME] [--as AGENT]  (stdio MCP server)',
    '',
  ]
  for (const [group, list] of groups) {
    out.push(`${group}:`)
    for (const c of list) out.push(`  ${c.name.padEnd(width)}${c.summary}`)
    out.push('')
  }
  out.push('Session: --session NAME or EXH_SESSION. State root: ~/.exhuman (EXH_HOME).')
  out.push(
    'Agents: --as NAME or EXH_AGENT names your steps, so several agents can edit one session: undo and redo stay on your own.',
  )
  return out.join('\n')
}

export function commandHelp(def: CliCommand): string {
  const out = [
    `exh ${def.name}${def.positional.length ? ' ' + def.positional.map(p => `[${p}]`).join(' ') : ''}${def.assignments ? ' [key=value ...]' : ''} [options]`,
    '',
    def.summary,
  ]
  if (def.description) out.push('', def.description)
  if (def.fields.length) {
    out.push('', 'Options:')
    for (const f of def.fields) {
      const type =
        f.kind === 'enum'
          ? f.values!.join('|')
          : f.kind === 'array'
            ? `${f.item},...`
            : f.kind === 'unknown'
              ? 'value'
              : f.kind
      const flag = `--${f.key.replace(/[A-Z]/g, c => '-' + c.toLowerCase())} <${type}>`
      const extra = [
        f.optional ? '' : 'required',
        f.defaultValue !== undefined ? `default ${JSON.stringify(f.defaultValue)}` : '',
      ]
        .filter(Boolean)
        .join(', ')
      out.push(`  ${flag.padEnd(34)} ${f.description ?? ''}${extra ? ` (${extra})` : ''}`)
    }
  }
  if (def.assignments) out.push('', `Bare key=value arguments set entries of --${def.assignments}.`)
  if (def.examples.length) {
    out.push('', 'Examples:')
    for (const e of def.examples) out.push(`  exh ${e.cli}${e.note ? `    # ${e.note}` : ''}`)
  }
  out.push(
    '',
    `${def.readOnly ? 'Read-only.' : def.scope === 'session' ? `Journaled (undo/redo), returns ${def.name === 'run' || def.name === 'character' ? '{changes, revision}' : '{changed, diff, revision}'}.` : ''} JSON schemas: exh describe ${def.name}`,
  )
  return out.join('\n')
}

async function confirmTerms(): Promise<boolean> {
  const [{createInterface}, {termsText}] = await Promise.all([import('node:readline/promises'), import('./setup.ts')])
  process.stderr.write((await termsText()) + '\n\n')
  if (!process.stdin.isTTY || !process.stderr.isTTY) return false
  const rl = createInterface({input: process.stdin, output: process.stderr})
  const answer = await rl.question('Type "yes" to accept these terms and download: ')
  rl.close()
  return answer.trim().toLowerCase() === 'yes'
}

/** Loads the contracts only after a mistake: they would double the CLI's start-up time. */
async function closestCommands(first: string, second?: string): Promise<string[]> {
  const {closestNames} = await import('@exhuman/contracts')
  const names = commands.map(command => command.name)
  const spaced = second !== undefined && !/[=/-]/.test(second) ? closestNames(`${first}.${second}`, names) : []
  return spaced.length ? spaced : closestNames(first, names)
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
    await serveMcp({session: globals.session, agent: globals.agent})
    return -1 // keep running
  }
  try {
    const resolved = resolveCommand(first, rest[1])
    if (!resolved) {
      const near = await closestCommands(first, rest[1])
      throw new ExhError(
        'unknown_command',
        `Unknown command "${first}".`,
        near.length
          ? `Did you mean ${near.map(name => `\`${name}\``).join(', ')}? \`exh help\` lists every command.`
          : 'Run `exh help` or `exh describe --search <text>`.',
      )
    }
    const {command: def, words} = resolved
    const args = rest.slice(words)
    if (globals.help) {
      process.stdout.write(commandHelp(def) + '\n')
      return 0
    }
    let input = parseCommandArgs(def, args)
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
    const result =
      def.scope === 'local'
        ? await (await import('./commands/local.ts')).runLocal(def.name, input, {sessionName: globals.session})
        : await (
            await import('./client.ts')
          ).runRemote(def.name, input, {session: globals.session, agent: globals.agent})
    if (def.name === 'guide' && !globals.json) process.stdout.write((result as any).guide + '\n')
    else print(result, globals)
    return 0
  } catch (error) {
    const body = toErrorBody(error)
    if (globals.json || !process.stdout.isTTY)
      process.stdout.write((globals.compact ? JSON.stringify({error: body}) : readableJson({error: body})) + '\n')
    else process.stderr.write(`error [${body.code}]: ${body.message}${body.hint ? `\nhint: ${body.hint}` : ''}\n`)
    return body.code === 'invalid_input' || body.code === 'unknown_command' ? 2 : 1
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

async function readStdin(): Promise<string> {
  const chunks: Buffer[] = []
  for await (const chunk of process.stdin) chunks.push(chunk as Buffer)
  return Buffer.concat(chunks).toString('utf8')
}
