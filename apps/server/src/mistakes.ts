// Explains a call that failed: every mistake in it at once, what is allowed, and the corrected call when
// there is no doubt about it. Loaded only after a failure. The daemon decides what is wrong; this reads the
// same call against the manifest and the catalog, and keeps the daemon's words for what they do not cover.
import type {CliCommand, FieldInfo} from '@exhuman/contracts'
import {closestNames, distance} from '@exhuman/contracts/suggest'
import {ArgumentError, looseValue, parseCommandArgs, type ArgProblem} from './argv.ts'
import {callText, kebab, shellWord, type Surface, type Who} from './call.ts'
import {
  BODY_CONTROLS,
  BODY_KEYS,
  choiceKind,
  choices,
  CONTROL_TABLES,
  controlsFor,
  controlTable,
  type Control,
} from './catalog.ts'
import {readColor} from './colors.ts'
import {ExhError, toErrorBody, type ErrorBody} from './errors.ts'
import {range} from './help.ts'
import {commandNamed, commands} from './manifest.ts'
import {search} from './search.ts'

type Values = Record<string, unknown>
export interface Call {
  readonly surface: Surface
  readonly def?: CliCommand | undefined
  readonly input?: unknown
  readonly who?: Who | undefined
  /** The session the call was for, named by the call or not. */
  readonly session?: string | undefined
}

const isRecord = (value: unknown): value is Values =>
  value !== null && typeof value === 'object' && !Array.isArray(value)
const plain = (text: string) => text.toLowerCase().replace(/[^a-z0-9]/g, '')
const quoted = (value: unknown) => JSON.stringify(value) ?? 'nothing'
const HEX = /^#[0-9a-f]{6}$/i

/** The one name this must have been: another spelling of it, or a slip that is far from every other name. */
export function certainName(wrong: string, names: ReadonlyArray<string>): string | undefined {
  const wanted = plain(wrong)
  if (!wanted) return undefined
  const ranked = names.map(name => ({name, off: distance(wanted, plain(name))})).sort((a, b) => a.off - b.off)
  const [first, second] = ranked
  if (!first || first.off > (wanted.length < 4 ? 0 : wanted.length < 8 ? 1 : 2)) return undefined
  return second && second.off <= first.off ? undefined : first.name
}

const nearest = (wrong: string, names: ReadonlyArray<string>) => {
  const near = closestNames(wrong, names)
  return near.length ? `, nearest ${near.join(', ')}` : ''
}

/** `172cm`, `1.78 m`, `45%`: the number, in cm for a length in metres. */
function numberIn(text: string): number | undefined {
  const [, digits, unit] = /^\s*(-?\d+(?:\.\d+)?)\s*(m|cm|mm|px|%|°|deg|degrees)?\s*$/i.exec(text) ?? []
  if (digits === undefined) return undefined
  return unit?.toLowerCase() === 'm' ? Math.round(Number(digits) * 1e4) / 100 : Number(digits)
}

const round = (value: number) => Math.round(value * 100) / 100

/** Reads one call, writes the mistakes down, and corrects a copy of the input as it goes. */
class Reader {
  readonly problems: string[] = []
  /** Keys and values the problems are about, to tell whether the daemon's complaint is among them. */
  readonly about: string[] = []
  certain = true
  /** The command the call was meant for, when its keys belong to another one. */
  other: string | undefined
  readonly fixed: Values
  readonly surface: Surface
  readonly def: CliCommand
  /** Limits of this body that the daemon named. */
  readonly limits: {readonly min: number; readonly max: number} | undefined

  /** The daemon's words. A name it did not complain about is one it can read. */
  readonly said: string

  constructor(surface: Surface, def: CliCommand, input: Values, said = '', limits?: {min: number; max: number}) {
    this.said = said
    this.surface = surface
    this.def = def
    this.limits = limits
    this.fixed = structuredClone(input)
  }

  say(text: string, about: ReadonlyArray<unknown>, certain: boolean) {
    this.problems.push(text)
    this.about.push(...about.map(String))
    if (!certain) this.certain = false
  }

  option = (key: string) => (this.surface === 'cli' ? kebab(key) : key)

  get values(): Values {
    const key = this.def.assignments!
    const present = this.fixed[key]
    return isRecord(present) ? present : ((this.fixed[key] = {}) as Values)
  }

  read(problems: ReadonlyArray<ArgProblem>) {
    const {def, fixed} = this
    const known = new Map(def.fields.map(field => [field.key, field]))
    for (const problem of problems) {
      const field = known.get(problem.key)
      if (problem.kind === 'unknown')
        this.misplaced(problem.key, problem.raw === undefined ? true : looseValue(problem.raw))
      // The check below says what is wrong with it.
      else if (problem.kind === 'value' && field && ['number', 'boolean'].includes(field.kind))
        fixed[problem.key] = problem.raw
      else this.say(problem.text, [problem.key], false)
    }
    for (const key of Object.keys(fixed)) {
      if (known.has(key)) continue
      const value = fixed[key]
      delete fixed[key]
      // JSON callers may leave out `values`.
      if (def.assignments) this.values[key] = value
      else this.misplaced(key, value)
    }
    for (const field of def.fields) {
      const value = fixed[field.key]
      if (value === undefined) {
        if (!field.optional) this.say(`${this.option(field.key)} is missing`, [field.key], false)
      } else if (field.key === def.assignments && isRecord(value)) this.table(value)
      else this.field(field, value)
    }
    return this
  }

  control(key: string): Control | undefined {
    const list = controlsFor(this.def.name, this.fixed)
    return (
      list?.find(c => c.key === key) ?? list?.find(c => plain(c.key) === plain(key) || plain(c.label) === plain(key))
    )
  }

  /** A key that is not an option: a slip, one of key=value, or an option of another command. */
  misplaced(key: string, value: unknown) {
    const {def, fixed} = this
    const shown = this.surface === 'cli' ? `--${key}` : quoted(key)
    const control = def.assignments
      ? (this.control(key.replace(/-([a-z])/g, (_, c: string) => c.toUpperCase())) ?? this.control(key))
      : undefined
    if (control) {
      this.values[control.key] = value
      return this.say(`${shown} is a key: write ${control.key}=${String(value)}`, [key], true)
    }
    const names = def.fields.map(field => field.key)
    const name = certainName(key, names)
    if (name !== undefined && fixed[name] === undefined) {
      const field = def.fields.find(f => f.key === name)!
      fixed[name] = field.kind === 'array' && !Array.isArray(value) ? String(value).split(',') : value
      return this.say(`no option ${shown}, it is ${this.option(name)}`, [key], true)
    }
    if (this.elsewhere(key, value, shown)) return
    this.say(
      `no option ${shown}; it has ${
        names
          .filter(n => n !== def.assignments)
          .map(this.option)
          .join(', ') || 'none'
      }`,
      [key],
      false,
    )
  }

  /** A key of another command. The call is that command when it asks for nothing else. */
  elsewhere(key: string, value: unknown, shown: string): boolean {
    const table = CONTROL_TABLES.find(name => name !== this.def.name && controlTable(name).some(c => c.key === key))
    if (table === undefined) return false
    const alone = Object.keys(this.fixed).every(
      k => k === this.def.assignments && Object.keys(this.values).length === 0,
    )
    const [command = '', part] = table.split(' ')
    const target = commandNamed(command)
    if (alone && target?.assignments && part === undefined) {
      this.other = command
      this.values[key] = value
    }
    this.say(`${shown} is a key of ${table}`, [key], this.other === command)
    return true
  }

  table(values: Values) {
    const {def} = this
    const list = controlsFor(def.name, this.fixed)
    const spare = def.fields.find(field => field.key === def.assignments)
    for (const [key, value] of Object.entries(values)) {
      if (!list) {
        if (spare) this.field({...spare, kind: 'unknown', key}, value, values)
        continue
      }
      const control = this.control(key)
      if (control) {
        if (typeof value === 'string' && control.min !== undefined && numberIn(value) === undefined && !HEX.test(value))
          this.say(`${key} ${quoted(value)} is not a number (${range(control)})`, [key], false)
        else this.number(key, value, this.boundsOf(control), values)
        continue
      }
      if (def.name === 'body.set' && BODY_KEYS.includes(key)) continue
      const field = def.fields.find(f => f.key === key || kebab(f.key) === key)
      if (field && this.fixed[field.key] === undefined) {
        delete values[key]
        this.fixed[field.key] = value
        this.say(`${key} is an option: write --${kebab(field.key)}`, [key], true)
        continue
      }
      delete values[key]
      const keys = list.map(c => c.key)
      const name = certainName(key, keys)
      const option = certainName(
        key,
        def.fields.map(f => f.key).filter(k => k !== def.assignments),
      )
      if (name !== undefined && values[name] === undefined) {
        values[name] = value
        this.say(`no key ${key}, it is ${name}`, [key], true)
        this.number(name, value, this.boundsOf(this.control(name)!), values)
      } else if (option !== undefined && this.fixed[option] === undefined) {
        this.fixed[option] = value
        this.say(`no key ${key}, it is the option ${this.option(option)}`, [key], true)
      } else if (!this.elsewhere(key, value, key))
        this.say(
          `no key ${key}${nearest(key, keys) || (keys.length <= 30 ? `; it has ${keys.join(', ')}` : '')}`,
          [key],
          false,
        )
    }
  }

  boundsOf(control: Control): {min?: number | undefined; max?: number | undefined; unit?: string} {
    if (this.def.name !== 'body.set') return control
    const {unit} = BODY_CONTROLS.find(c => c.key === control.key)!
    // The daemon names the measurement first: "Hip must be within ...", not "High Hip".
    const live = this.limits && plain(this.said).startsWith(`${plain(control.key)}must`) ? this.limits : control
    return {min: live.min, max: live.max, unit}
  }

  number(
    key: string,
    value: unknown,
    bounds: {min?: number | undefined; max?: number | undefined; unit?: string},
    into: Values,
    name = key,
  ) {
    let given = value
    if (typeof value === 'string') {
      const read = numberIn(value)
      if (read === undefined) return
      given = into[key] = read
      if (!/^\s*-?[\d.]+\s*$/.test(value))
        this.say(`${name} ${quoted(value)} is not a number: write ${read}`, [key], true)
    }
    if (typeof given !== 'number') return
    const {min = -Infinity, max = Infinity, unit = ''} = bounds
    if (given >= min && given <= max) return
    const inside = (n: number) => n >= min && n <= max
    const allowed = `${range(bounds)}${unit && ` ${unit}`}`
    const other =
      unit === 'cm'
        ? [
            [round(given * 100), 'm'],
            [round(given / 10), 'mm'],
            [round(given * 2.54), 'in'],
          ].find(([n]) => inside(n as number))
        : undefined
    if (other) {
      into[key] = other[0]
      return this.say(
        `${name} ${given} is outside ${allowed} (${given} ${other[1]} is ${other[0]} cm)`,
        [key, given],
        true,
      )
    }
    if (max === 1 && min >= -1 && given > 1 && given <= 100) {
      into[key] = given / 100
      return this.say(`${name} ${given} is outside ${allowed} (${given} % is ${given / 100})`, [key, given], true)
    }
    into[key] = given < min ? min : max
    this.say(`${name} ${given} is outside ${allowed}`, [key, given], true)
  }

  field(field: FieldInfo, value: unknown, into: Values = this.fixed) {
    const {key, kind} = field
    const name = into === this.fixed ? this.option(key) : key
    const catalog = choiceKind(this.def.name, key)
    if (field.color && typeof value === 'string') {
      if (HEX.test(value) || /^(none|default|reset|off)$/.test(value)) return
      if (kind === 'unknown' && numberIn(value) !== undefined && field.min !== undefined) return
      const color = readColor(value, this.def.name)
      if (color) into[key] = color
      return this.say(`${name} ${quoted(value)} is not a #RRGGBB color`, [key, value], color !== undefined)
    }
    if (kind === 'number' || (kind === 'unknown' && typeof value === 'number')) {
      if (typeof value === 'string' && numberIn(value) === undefined)
        return this.say(`${name} ${quoted(value)} is not a number${range(field) && ` (${range(field)})`}`, [key], false)
      return this.number(key, value, field, into, name)
    }
    if (kind === 'boolean' && typeof value !== 'boolean') {
      const yes = /^(true|yes|on|1)$/i.test(String(value))
      const no = /^(false|no|off|0)$/i.test(String(value))
      if (yes || no) into[key] = yes
      return this.say(`${name} ${quoted(value)} is not true or false`, [key], yes || no)
    }
    if (kind === 'array') {
      const list = Array.isArray(value) ? value : [value]
      if (!list.every(item => typeof item === 'string')) return
      if (!field.values && !catalog) return
      into[key] = list.map(item => this.choice(field, name, item, catalog) ?? item)
      return
    }
    if ((kind === 'enum' || catalog) && typeof value === 'string')
      into[key] = this.choice(field, name, value, catalog) ?? value
  }

  /** The value to use instead, when there is one. Says what is wrong with a value that is not on the list. */
  choice(field: FieldInfo, name: string, value: string, catalog: string | undefined): string | undefined {
    const list = field.values?.map(id => ({id, name: ''})) ?? choices(catalog!)
    const same =
      list.find(c => plain(c.id) === plain(value)) ?? list.find(c => c.name && plain(c.name) === plain(value))
    // The daemon reads most ids and names in any spelling; the words of an option only as they are.
    if (value === '' || field.values?.includes(value) || same?.id === value) return undefined
    if (same && !field.values && !this.said.includes(`"${value}"`)) return undefined
    if (field.values === undefined && value === 'none') return undefined
    const ids = list.map(c => c.id)
    // What a search for the word finds for this very option.
    const found = [
      ...new Set(
        search(value.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[-_]/g, ' '))
          .filter(hit => hit.command === this.def.name && typeof hit.input[field.key] === 'string')
          .map(hit => String(hit.input[field.key])),
      ),
    ].filter(id => ids.includes(id))
    const fix = same?.id ?? certainName(value, ids) ?? (found.length === 1 ? found[0] : undefined)
    const near = fix ? [fix] : found.length ? found.slice(0, 4) : closestNames(value, ids)
    const allowed =
      !fix && (ids.length <= 20 || !near.length)
        ? `; one of ${ids.slice(0, 40).join(', ')}`
        : `; nearest ${near.join(', ')}`
    this.say(`${name} ${quoted(value)} is unknown${allowed}`, [field.key, value], fix !== undefined)
    return fix
  }
}

const more = (surface: Surface, topic: string) =>
  surface === 'mcp' ? `exh_guide ${JSON.stringify({topic})}` : `exh describe ${topic}`

const withoutIssues = (details: unknown, keep: boolean) => {
  if (keep || !isRecord(details)) return details
  const {issues: _, ...rest} = details
  return Object.keys(rest).length ? rest : undefined
}

/** One line, and nothing of a stack. */
const firstLine = (text: string) =>
  text
    .split(/\n\s+at /)[0]!
    .replace(/\s*\n\s*/g, ' ')
    .trim()

/** Whether the daemon's words are about one of these keys and values. */
const covers = (said: string, about: ReadonlyArray<string>) =>
  about.some(word => plain(word).length > 1 && plain(said).includes(plain(word)))

/** What is wrong with a call, as far as the manifest and the catalog know. */
export const problemsIn = (def: CliCommand, input: Values): ReadonlyArray<string> =>
  new Reader('cli', def, input).read([]).problems

/** The steps of a run, each read on its own: the daemon stops at the first that fails. */
function runProblems(surface: Surface, steps: ReadonlyArray<unknown>) {
  const problems: string[] = []
  const about: string[] = []
  steps.forEach((step, index) => {
    if (!isRecord(step)) return
    const name = String(step.command)
    const def = commandNamed(name)
    const where = `step ${index + 1}`
    if (!def) {
      problems.push(
        `${where}: unknown command ${quoted(name)}${nearest(
          name,
          commands.map(c => c.name),
        )}`,
      )
      about.push(name)
      return
    }
    const reader = new Reader(surface, def, isRecord(step.input) ? step.input : {}).read([])
    if (reader.problems.length) problems.push(`${where} ${name}: ${reader.problems.join('; ')}`)
    about.push(...reader.about)
  })
  return {problems, about}
}

/** The error as the caller sees it. `keepIssues` leaves the list of schema issues in for `--json`. */
export function explain(error: unknown, call: Call, keepIssues = false): ErrorBody {
  const {surface, def, who} = call
  const errno = error as {code?: unknown; path?: unknown} | null
  if (error instanceof Error && !(error instanceof ExhError)) {
    if (errno?.code === 'ENOENT') return {code: 'not_found', message: `No such file: ${String(errno.path)}`}
    if (errno?.code === 'EISDIR' || errno?.code === 'EACCES')
      return {code: 'invalid_input', message: `Cannot read the file: ${firstLine(error.message)}`}
    if (error instanceof SyntaxError) return {code: 'invalid_input', message: `Not JSON: ${firstLine(error.message)}`}
  }
  const body = toErrorBody(error)
  const details = withoutIssues(body.details, keepIssues)
  const {details: _all, ...rest} = body
  const base = {...rest, message: firstLine(body.message), ...(details === undefined ? {} : {details})}
  if (body.code === 'no_session') {
    const open = commandNamed('session.open')!
    const {hint: _hint, ...known} = base
    return {...known, fix: callText(surface, open, call.session ? {name: call.session} : {})}
  }
  if (body.code !== 'invalid_input' || !def) return base

  const given = error instanceof ArgumentError ? error.input : isRecord(call.input) ? call.input : {}
  const asked = !(error instanceof ArgumentError)
  const said = base.message.replace(/^Invalid input for [\w.-]+: /, '').replace(/\.$/, '')
  if (def.name === 'run' && Array.isArray(given.commands)) {
    const {problems, about} = runProblems(surface, given.commands)
    const covered = covers(said, about)
    const all = covered ? problems : [said, ...problems]
    return {...base, message: `run: ${all.join('. ')}. Nothing was changed.`}
  }
  const [, low, high] = /must be within (-?[\d.]+)–(-?[\d.]+)/.exec(said) ?? []
  const limits = def.name === 'body.set' && low && high ? {min: Number(low), max: Number(high)} : undefined
  const reader = new Reader(surface, def, given, asked ? said : '', limits).read(
    asked ? [] : (error as ArgumentError).problems,
  )
  const covered = !asked || covers(said, reader.about)
  if (!covered) {
    reader.problems.unshift(said)
    reader.certain = false
  }
  if (!reader.problems.length) return base
  const target = reader.other === undefined ? def : commandNamed(reader.other)!
  const fix = reader.certain ? callText(surface, target, reader.fixed, who) : undefined
  const problems = reader.problems.join('; ')
  // An error in a script starts with its place and the command there: `hero.js:3:1 hair.set: ...`.
  const placed = def.name === 'run' && /^[^\s:]+:\d+:\d+ /.test(problems)
  return {
    code: base.code,
    ...(details === undefined ? {} : {details}),
    message: placed ? problems : `${def.name}: ${problems}`,
    // The daemon's own hint says more than ours when the problem is one only it knows.
    ...(fix ? {fix} : {hint: (!covered && body.hint) || more(surface, def.name)}),
  }
}

/** Verbs people try, and the one the command has. */
const VERBS: Readonly<Record<string, ReadonlyArray<string>>> = {
  params: ['get', 'show', 'read', 'list', 'info', 'values'],
  set: ['add', 'apply', 'change', 'edit', 'use', 'update'],
  open: ['create', 'new', 'start', 'load'],
}
const WHOLE: Readonly<Record<string, string>> = {
  screenshot: 'render',
  picture: 'render',
  image: 'render',
  photo: 'render',
  save: 'session.save',
  open: 'session.open',
  new: 'session.open',
  sessions: 'session.list',
  status: 'daemon.status',
  sheet: 'render.sheet',
  compare: 'render.compare',
  light: 'scene.light',
}

/** The command a wrong name must have meant. */
function meant(name: string): string | undefined {
  const names = commands.map(command => command.name)
  const whole = Object.hasOwn(WHOLE, name) ? WHOLE[name] : undefined
  if (whole) return whole
  const [group = '', verb = ''] = name.split(/[._]/)
  const right = Object.keys(VERBS).find(key => VERBS[key]!.includes(verb))
  // `body.get` is one letter from `body.set` and the opposite of it.
  if (right) return names.find(other => other === `${group}.${right}`)
  return certainName(name, names)
}

/** An unknown command, with the arguments after it (CLI words, or the input of an MCP call). */
export function unknownCommand(name: string, rest: ReadonlyArray<string> | Values, {surface, who}: Call): ErrorBody {
  const names = commands.map(command => command.name)
  const words = Array.isArray(rest) ? (rest as ReadonlyArray<string>) : []
  const spaced = words[0] !== undefined && /^[a-z-]+$/i.test(words[0]) ? `${name}.${words[0]}` : undefined
  const joined = spaced === undefined ? undefined : meant(spaced)
  const right = joined ?? meant(name)
  const def = right === undefined ? undefined : commandNamed(right)
  const args = joined === undefined ? words : words.slice(1)
  const message = `Unknown command "${name}".`
  if (def) {
    let fix: string | undefined
    if (surface === 'mcp') fix = callText(surface, def, rest as Values, who)
    else
      try {
        parseCommandArgs(def, [...args])
        fix = [callText(surface, def, {}, who), ...args.map(shellWord)].join(' ')
      } catch {
        // The arguments have mistakes of their own: the name is what is certain.
        fix = undefined
      }
    return {
      code: 'unknown_command',
      message: `${message} It is ${def.name}.`,
      ...(fix ? {fix} : {hint: more(surface, def.name)}),
    }
  }
  const group = names.filter(other => other.startsWith(`${name}.`))
  const near = group.length ? group : closestNames(spaced ?? name, names)
  return {
    code: 'unknown_command',
    message: `${message}${near.length ? ` ${group.length ? 'It has' : 'Nearest'}: ${near.join(', ')}.` : ''}`,
    hint: surface === 'mcp' ? 'exh_guide {"topic":"<plain words>"} finds commands' : 'exh search <plain words>',
  }
}
