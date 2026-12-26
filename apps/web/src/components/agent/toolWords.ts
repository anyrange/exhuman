// A tool call as one line for a person, and what its answer holds: agents call exh_run, exh_call and
// exh_guide (apps/server/src/mcp-tools.ts), which name the commands they run.
import {commandsByName, toolName, type CommandGroup} from '@exhuman/contracts'
import * as Predicate from 'effect/Predicate'

export interface ToolCall {
  readonly title: string
  readonly tool?: string | undefined
  readonly status: 'running' | 'completed' | 'failed'
  readonly input?: unknown
  readonly output?: unknown
  readonly content?: unknown
}

/** `doing` while it runs, `done` after. */
interface Words {
  readonly doing: string
  readonly done: string
}

const words = (doing: string, done: string): Words => ({doing, done})
const field = (value: unknown, name: string) =>
  Predicate.hasProperty(value, name) ? (value as Record<string, unknown>)[name] : undefined
const stringField = (value: unknown, name: string) => {
  const found = field(value, name)
  return typeof found === 'string' && found !== '' ? found : undefined
}

const PARTS: Partial<Record<CommandGroup, string>> = {
  character: 'the character',
  body: 'the body',
  face: 'the face',
  hair: 'the hair',
  clothing: 'the clothes',
  pose: 'the pose',
  scene: 'the light',
}

/** Commands whose group says less than their name. */
const PART_OF: Readonly<Record<string, string>> = {
  'eyes.set': 'the eyes',
  'eyes.preset': 'the eyes',
  'skin.set': 'the skin',
  'lips.set': 'the lips',
  'makeup.set': 'the makeup',
  'brows.set': 'the brows',
  'lashes.set': 'the lashes',
  'beard.set': 'the beard',
  'stubble.set': 'the stubble',
  'face.expression': 'the expression',
  'hands.set': 'the hands',
  'feet.set': 'the feet',
  'scene.backdrop': 'the background',
  'scene.style': 'the drawing style',
}

const VIEWS: Readonly<Record<string, string>> = {
  front: 'the front',
  back: 'the back',
  left: 'the left side',
  right: 'the right side',
  'three-quarter': 'three quarters',
  threeQuarter: 'three quarters',
  face: 'the face',
  eyes: 'the eyes',
}
const viewWords = (view: string | undefined) =>
  view === undefined ? 'the character' : (VIEWS[view] ?? (view.startsWith('face') ? 'the face' : 'the character'))

const COMMANDS: Readonly<Record<string, Words>> = {
  'render.sheet': words('Looking from several sides', 'Looked from several sides'),
  'render.compare': words('Comparing with the picture', 'Compared with the picture'),
  'render.diff': words('Comparing two looks', 'Compared two looks'),
  'render.frames': words('Looking at the motion', 'Looked at the motion'),
  match: words('Fitting it to the pictures', 'Fitted it to the pictures'),
  qa: words('Checking for mistakes', 'Checked for mistakes'),
  export: words('Exporting', 'Exported a file'),
  'session.save': words('Saving the project', 'Saved the project'),
  'session.info': words('Reading the settings', 'Read the settings'),
  'catalog.list': words('Looking through what there is', 'Looked through what there is'),
  'state.set': words('Changing a setting', 'Changed a setting'),
  undo: words('Undoing a step', 'Undid a step'),
  redo: words('Redoing a step', 'Redid a step'),
  'snapshot.create': words('Keeping a version', 'Kept a version'),
  'snapshot.restore': words('Going back to a version', 'Went back to a version'),
  'clothing.settle': words('Letting the clothes fall', 'Let the clothes fall'),
}

const commandNames = new Map(
  [...commandsByName.keys()].flatMap(name => [[name, name] as const, [toolName(name), name] as const]),
)
const commandCalled = (name: string | undefined) => {
  const known = name === undefined ? undefined : commandNames.get(name)
  return known === undefined ? undefined : commandsByName.get(known)
}

const partOf = (name: string) => {
  const command = commandCalled(name)
  if (command === undefined || command.readOnly) return undefined
  return PART_OF[command.name] ?? PARTS[command.group]
}

const listed = (names: ReadonlyArray<string>) =>
  names.length <= 1 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`

/** The functions a script calls, in order, each once. */
export const scriptCommands = (script: string) => [
  ...new Set(
    [...script.matchAll(/(?<![\w.$])([a-z][a-z-]*(?:\.[a-zA-Z][a-zA-Z-]*)?)\s*\(/g)].flatMap(([, name = '']) => {
      const command = commandCalled(name)
      return command === undefined ? [] : [command.name]
    }),
  ),
]

const runWords = (input: unknown): Words => {
  const steps = field(input, 'commands')
  const commands = Array.isArray(steps)
    ? steps.flatMap(step => stringField(step, 'command') ?? [])
    : scriptCommands(stringField(input, 'script') ?? '')
  const parts = [...new Set(commands.flatMap(name => partOf(name) ?? []))]
  if (parts.length > 0) {
    // A long list says less than its size.
    const what = parts.length > 3 || parts.includes('the character') ? 'the character' : listed(parts)
    return words(`Changing ${what}`, `Changed ${what}`)
  }
  const [only] = commands
  if (only !== undefined) return callWords(only, {})
  return words('Looking at the character', 'Looked at the character')
}

const callWords = (name: string, input: unknown): Words => {
  const command = commandCalled(name)
  if (command === undefined) return words('Working', 'Worked')
  const known = COMMANDS[command.name]
  if (known !== undefined) return known
  if (command.name === 'run') return runWords(input)
  if (command.name === 'render') {
    const view = viewWords(stringField(input, 'view'))
    return words(`Looking at ${view}`, `Looked at ${view}`)
  }
  const part = partOf(command.name)
  if (part !== undefined) return words(`Changing ${part}`, `Changed ${part}`)
  const group = PARTS[command.group]
  if (command.readOnly) return group === undefined ? READ : words(`Measuring ${group}`, `Measured ${group}`)
  return words('Working', 'Worked')
}

const READ = words('Reading the settings', 'Read the settings')

const guideWords = (input: unknown): Words => {
  const topic = stringField(input, 'topic')?.split(',').join(', ')
  return topic === undefined
    ? words('Reading the guide', 'Read the guide')
    : words(`Reading up on ${topic}`, `Read up on ${topic}`)
}

const EXH = /exh_(run|call|guide)\b/

const wordsOf = ({title, tool, input}: ToolCall): Words => {
  const name = `${tool ?? ''} ${title}`
  switch (EXH.exec(name)?.[1]) {
    case 'run':
      return runWords(input)
    case 'call':
      return callWords(stringField(input, 'command') ?? '', field(input, 'input'))
    case 'guide':
      return guideWords(input)
  }
  if (name.includes('submit_result')) return words('Writing down the result', 'Wrote down the result')
  if (/ToolSearch/i.test(name)) return words('Getting its tools ready', 'Got its tools ready')
  const plain = title.trim() || (tool ?? 'a tool')
  return words(plain, plain)
}

export const toolLine = (call: ToolCall): string => {
  const {doing, done} = wordsOf(call)
  return call.status === 'running' ? doing : call.status === 'failed' ? `${doing} did not work` : done
}

/** Every text in an answer, whichever way the coding agent wraps it. */
const textsIn = (value: unknown): ReadonlyArray<string> => {
  if (typeof value === 'string') return [value]
  if (Array.isArray(value)) return value.flatMap(textsIn)
  if (!Predicate.isObject(value)) return []
  const kind = field(value, 'type')
  if (kind === 'image' || kind === 'audio') return []
  if (typeof field(value, 'text') === 'string') return [String(field(value, 'text'))]
  return field(value, 'content') === undefined ? [JSON.stringify(value, null, 2)] : textsIn(field(value, 'content'))
}

// An answer that is long is cut in the middle of its JSON, so the paths are found, not parsed.
const PICTURE = /\\?"path\\?"\s*:\s*\\?"((?:[^"\\]|\\\\)+\.(?:png|jpe?g|webp))\\?"/gi

const answerOf = ({output, content}: ToolCall) => {
  const texts = textsIn(output)
  return texts.length > 0 ? texts : textsIn(content)
}

/** The pictures an answer names, by their paths. */
export const picturesIn = (call: ToolCall): ReadonlyArray<string> => [
  ...new Set(
    [...textsIn(call.output), ...textsIn(call.content)].flatMap(text =>
      [...text.matchAll(PICTURE)].map(([, path = '']) => path.replaceAll('\\\\', '\\')),
    ),
  ),
]

const SHOWN = 6000
const shortened = (text: string) => (text.length <= SHOWN ? text : `${text.slice(0, SHOWN)}\n…`)

/** What it was given and what came back, to read when the line is opened. */
export const toolDetails = (call: ToolCall): {readonly input: string; readonly output: string} => {
  const {input} = call
  const script = stringField(input, 'script')
  const given =
    script ?? (input === undefined ? '' : typeof input === 'string' ? input : JSON.stringify(input, null, 2))
  return {input: shortened(given), output: shortened(answerOf(call).join('\n\n'))}
}
