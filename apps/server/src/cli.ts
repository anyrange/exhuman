// `exh`: the exhuman command line. JSON on stdout when piped (or --json),
// readable text on a TTY. Errors are {error:{code,message,hint}} + exit code 1/2.
import {readFile} from 'node:fs/promises'
import {createInterface} from 'node:readline/promises'
import {parseCommandArgs, splitGlobals, type Globals} from './argv.ts'
import {runRemote} from './client.ts'
import {ExhError, toErrorBody} from './errors.ts'
import {commandMap, commands} from './registry.ts'
import {fields, type AnyCommand, type RunEnv} from './spec.ts'

export {VERSION} from './version.ts'
import {VERSION} from './version.ts'

function print(value: unknown, globals: Globals) {
  const json = globals.json || !process.stdout.isTTY
  if (json) {
    process.stdout.write(JSON.stringify(value, null, globals.compact ? undefined : 2) + '\n')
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
  const groups = new Map<string, AnyCommand[]>()
  for (const c of commands) {
    if (!groups.has(c.group)) groups.set(c.group, [])
    groups.get(c.group)!.push(c)
  }
  const width = Math.max(...commands.map(c => c.name.length)) + 2
  const out = [
    `exh ${VERSION} — headless MetaHuman-style character editing for agents (exhuman, a fork of Humanoit)`,
    '',
    'Usage: exh [--session NAME] [--json] <command> [args] [--option value] [key=value ...]',
    '       exh <command> --help      exh describe <command>      exh guide',
    '       exh mcp [--session NAME]  (stdio MCP server)',
    '',
  ]
  for (const [group, list] of groups) {
    out.push(`${group}:`)
    for (const c of list) out.push(`  ${c.name.padEnd(width)}${c.summary}`)
    out.push('')
  }
  out.push('Session: --session NAME or EXH_SESSION. State root: ~/.exhuman (EXH_HOME).')
  return out.join('\n')
}

export function commandHelp(def: AnyCommand): string {
  const out = [
    `exh ${def.name}${def.positional?.length ? ' ' + def.positional.map(p => `[${p}]`).join(' ') : ''}${def.assignments ? ' [key=value ...]' : ''} [options]`,
    '',
    def.summary,
  ]
  if (def.description) out.push('', def.description)
  const info = fields(def.input)
  if (info.length) {
    out.push('', 'Options:')
    for (const f of info) {
      const type = f.kind === 'enum' ? f.values!.join('|') : f.kind === 'array' ? `${f.item},...` : f.kind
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
  if (def.examples?.length) {
    out.push('', 'Examples:')
    for (const e of def.examples) out.push(`  exh ${e.cli}${e.note ? `    # ${e.note}` : ''}`)
  }
  out.push(
    '',
    `${def.readOnly ? 'Read-only.' : def.scope === 'session' ? 'Journaled (undo/redo), returns {changed, diff, revision}.' : ''} JSON schemas: exh describe ${def.name}`,
  )
  return out.join('\n')
}

async function confirmTerms(): Promise<boolean> {
  const {termsText} = await import('./setup.ts')
  process.stderr.write((await termsText()) + '\n\n')
  if (!process.stdin.isTTY || !process.stderr.isTTY) return false
  const rl = createInterface({input: process.stdin, output: process.stderr})
  const answer = await rl.question('Type "yes" to accept these terms and download: ')
  rl.close()
  return answer.trim().toLowerCase() === 'yes'
}

export async function runLocal(def: AnyCommand, input: unknown, globals: Globals) {
  const parsed = def.input.safeParse(input ?? {})
  if (!parsed.success) {
    throw new ExhError(
      'invalid_input',
      parsed.error.issues.map(i => `${i.path.join('.') || '(input)'}: ${i.message}`).join('; '),
      `See \`exh ${def.name} --help\`.`,
    )
  }
  const env = {
    session: undefined,
    sessionName: globals.session,
    cwd: process.cwd(),
    page: async () => {
      throw new ExhError('internal', 'no page')
    },
    call: async () => {
      throw new ExhError('internal', 'no session')
    },
    services: null,
  } as RunEnv
  return def.run!(env, parsed.data as any)
}

export async function main(argv: string[]): Promise<number> {
  const {globals, rest} = splitGlobals(argv)
  // `exh daemon status` is the same as `exh daemon.status`.
  if (rest[0] && rest[1] && !commandMap.has(rest[0]) && commandMap.has(`${rest[0]}.${rest[1]}`))
    rest.splice(0, 2, `${rest[0]}.${rest[1]}`)
  const [name, ...args] = rest
  if (globals.version) {
    print({version: VERSION}, globals)
    return 0
  }
  if (!name || name === 'help') {
    if (args[0] && commandMap.has(args[0])) process.stdout.write(commandHelp(commandMap.get(args[0])!) + '\n')
    else process.stdout.write(usage() + '\n')
    return 0
  }
  if (name === 'mcp') {
    const {serveMcp} = await import('./mcp.ts')
    await serveMcp({session: globals.session})
    return -1 // keep running
  }
  try {
    const def = commandMap.get(name)
    if (!def)
      throw new ExhError(
        'unknown_command',
        `Unknown command "${name}".`,
        'Run `exh help` or `exh describe --search <text>`.',
      )
    if (globals.help) {
      process.stdout.write(commandHelp(def) + '\n')
      return 0
    }
    let input: Record<string, unknown>
    if (def.name === 'run' && args.length && !args[0]!.startsWith('--')) {
      const text = args[0] === '-' ? await readStdin() : await readFile(args[0]!, 'utf8')
      const data = JSON.parse(text)
      input = {commands: Array.isArray(data) ? data : data.commands}
    } else input = parseCommandArgs(def, args)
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
        ? await runLocal(def, input, globals)
        : await runRemote(def.name, input, {session: globals.session})
    if (def.name === 'guide' && !globals.json) process.stdout.write((result as any).guide + '\n')
    else print(result, globals)
    return 0
  } catch (error) {
    const body = toErrorBody(error)
    if (globals.json || !process.stdout.isTTY)
      process.stdout.write(JSON.stringify({error: body}, null, globals.compact ? undefined : 2) + '\n')
    else process.stderr.write(`error [${body.code}]: ${body.message}${body.hint ? `\nhint: ${body.hint}` : ''}\n`)
    return body.code === 'invalid_input' || body.code === 'unknown_command' ? 2 : 1
  }
}

async function readStdin(): Promise<string> {
  const chunks: Buffer[] = []
  for await (const chunk of process.stdin) chunks.push(chunk as Buffer)
  return Buffer.concat(chunks).toString('utf8')
}
