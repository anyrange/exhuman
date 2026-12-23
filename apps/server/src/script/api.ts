// The functions a script can call, made from the command contracts, so a new command is there at once.
import {
  allCommands,
  closestNames,
  fields,
  InvalidInput,
  unknownKeys,
  type AnyCommand,
  type FieldInfo,
} from '@exhuman/contracts'

export interface ScriptFunction {
  readonly command: string
  /** Where a script finds it: `['body', 'unpinAll']` is `body.unpinAll(...)`. */
  readonly path: ReadonlyArray<string>
}

const camel = (name: string) => name.replace(/-(\w)/g, (_, letter: string) => letter.toUpperCase())

export const scriptFunctions: ReadonlyArray<ScriptFunction> = allCommands
  .filter(command => command.batchable)
  .map(command => ({command: command.name, path: command.name.split('.').map(camel)}))

const isPlain = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const takesObject = (field: FieldInfo | undefined) =>
  field !== undefined && ['object', 'record', 'unknown'].includes(field.kind)

/** How a script writes a call: `hair.set(style, {color})`. */
export const signature = (command: AnyCommand): string => {
  const names = command.positional
  const rest = fields(command).filter(({key}) => !names.includes(key) && key !== command.assignments)
  const options = [
    ...(command.assignments === undefined ? [] : [`...${command.assignments}`]),
    ...rest.map(({key}) => key),
  ]
  const path = command.name.split('.').map(camel).join('.')
  return `${path}(${[...names, ...(options.length ? [`{${options.join(', ')}}`] : [])].join(', ')})`
}

/**
 * The command input that the arguments of a script call mean: leading values fill the positional
 * arguments of the contract, and an object at the end holds the others by name.
 */
export const scriptInput = (command: AnyCommand, args: ReadonlyArray<unknown>): Record<string, unknown> => {
  const known = new Map(fields(command).map(field => [field.key, field]))
  const wrong = (reason: string) => new InvalidInput({reason, hint: `Write ${signature(command)}.`})
  const input: Record<string, unknown> = {}
  const positional = [...command.positional]
  for (const [index, value] of args.entries()) {
    const last = index === args.length - 1
    const next = known.get(positional[0] ?? '')
    const named =
      isPlain(value) &&
      last &&
      (command.assignments !== undefined || !takesObject(next) || Object.keys(value).every(key => known.has(key)))
    if (named) {
      for (const [key, item] of Object.entries(value)) {
        if (key in input) throw wrong(`"${key}" is given twice.`)
        input[key] = item
      }
      continue
    }
    const key = positional.shift()
    if (key === undefined) throw wrong(`Unexpected argument ${JSON.stringify(value)}.`)
    if (value !== null) input[key] = value
  }
  const [unknown] = unknownKeys(command, input)
  if (unknown !== undefined) {
    const [near] = closestNames(unknown, [...known.keys()])
    throw wrong(`There is no option "${unknown}"${near === undefined ? '' : `; did you mean "${near}"?`}`)
  }
  return input
}
