// `exh describe`, `exh <command> --help` and the command list, written from the manifest and the catalog.
import type {CliCommand, FieldInfo} from '@exhuman/contracts'
import {kebab} from './call.ts'
import {choiceIds, choiceKind, controlsFor, type Control} from './catalog.ts'
import {commands} from './manifest.ts'

export const range = ({min, max}: {min?: number | undefined; max?: number | undefined}) =>
  min === undefined && max === undefined
    ? ''
    : max === undefined
      ? `>= ${min}`
      : min === undefined
        ? `<= ${max}`
        : `${min}..${max}`

/** `length 35..160, volume -30..100`; one range at the end when all are the same. */
export function controlList(list: ReadonlyArray<Control>): string {
  const shared = new Set(list.map(range))
  if (shared.size === 1 && list.length > 1) {
    const [only] = shared
    return `${list.map(c => c.key).join(', ')}${only ? ` (${only})` : ''}`
  }
  return list.map(c => `${c.key} ${range(c) || (c.group === 'color' ? '#hex' : '')}`.trim()).join(', ')
}

const typeOf = (field: FieldInfo): string => {
  const numbers = range(field)
  switch (field.kind) {
    case 'enum':
      return (field.values ?? []).join('|')
    case 'array':
      return field.values ? field.values.join('|') + ',...' : `${numbers || (field.item ?? 'value')},...`
    case 'number':
      return numbers || 'number'
    case 'string':
      return field.color ? '#RRGGBB' : 'text'
    case 'unknown':
      return [field.color ? '#RRGGBB' : '', numbers].filter(Boolean).join(' or ') || 'value'
    case 'record':
      return `key=value${numbers ? ` ${numbers}` : ''}`
    case 'object':
      return 'JSON'
    case 'boolean':
      return 'true|false'
  }
}

/** A catalog short enough to print whole. */
function choicesOf(command: string, field: string): string {
  const kind = choiceKind(command, field)
  if (kind === undefined) return ''
  const ids = choiceIds(kind)
  return ids.length <= 20
    ? `one of ${ids.join(', ')}`
    : `${ids.length} ids: exh guide ${kind === 'garments' ? 'clothing' : 'pose'}`
}

const sentence = (text: string) => (text.length <= 110 ? text : text.slice(0, 107).replace(/\s+\S*$/, '') + ' ...')

export const signature = (def: CliCommand) =>
  [
    `exh ${def.name}`,
    ...def.positional.map(key => {
      const required = def.fields.find(field => field.key === key)?.optional === false
      return required ? `<${key}>` : `[${key}]`
    }),
    ...(def.assignments ? ['key=value ...'] : []),
    ...(def.fields.some(field => !def.positional.includes(field.key) && field.key !== def.assignments)
      ? ['[options]']
      : []),
  ].join(' ')

const optionLine = (def: CliCommand, field: FieldInfo, whole: boolean) => {
  const name = def.positional.includes(field.key) ? `${field.key}, --${kebab(field.key)}` : `--${kebab(field.key)}`
  const known = choicesOf(def.name, field.key)
  const notes = [
    field.optional ? '' : 'required',
    field.defaultValue === undefined || JSON.stringify(field.defaultValue) === '{}'
      ? ''
      : `default ${JSON.stringify(field.defaultValue)}`,
  ].filter(Boolean)
  const about = whole || !known ? (field.description ?? '') : ''
  return `  ${name} <${typeOf(field)}>${notes.length ? ` (${notes.join(', ')})` : ''} ${[known, whole ? about : sentence(about)].filter(Boolean).join('. ')}`.trimEnd()
}

/** An example as it can be pasted: a shell reads an unquoted ` #` as the start of a comment. */
export const exampleText = (cli: string) =>
  `exh ${cli.replace(/^--session \S+ /, '').replace(/(?<= )(#[0-9a-fA-F]{6})(?= |$)/g, "'$1'")}`

/** Tables by group, or the first of each group when there are too many to print. */
function keyLines(def: CliCommand): string[] {
  if (def.name === 'body.detail')
    return ['breasts', 'glutes'].map(
      region => `Keys of ${region}: ${controlList(controlsFor(def.name, {region}) ?? [])}`,
    )
  const list = controlsFor(def.name)
  if (!list) return []
  if (list.length <= 45) return [`Keys: ${controlList(list)}`]
  const main = list.filter(control => !control.group.endsWith(' anatomy')).slice(0, 40)
  return [`Keys: ${controlList(main)}`, `${list.length - main.length} more: exh search <words>`]
}

/** One command. `whole` adds the long description and every example, for `--help`. */
export function describeText(def: CliCommand, whole = false): string {
  const keys = keyLines(def)
  const long = def.description ?? ''
  const needed = whole || (def.assignments !== undefined && !keys.length) || long.length <= 260
  const examples = whole ? def.examples : def.examples.slice(0, 2)
  return [
    signature(def),
    def.summary,
    ...(long && needed ? [long] : []),
    ...def.fields.filter(field => whole || field.key !== def.assignments).map(field => optionLine(def, field, whole)),
    ...keys,
    ...examples.map(({cli, note}) => `e.g. ${exampleText(cli)}${note ? `   # ${note}` : ''}`),
    [
      def.readOnly
        ? 'Changes nothing on the character.'
        : def.scope === 'session'
          ? 'One undo step; answers {changed, diff, revision}.'
          : '',
      whole ? '' : `Notes: exh ${def.name} --help.`,
      `JSON schemas: exh describe ${def.name} --full`,
    ]
      .filter(Boolean)
      .join(' '),
  ].join('\n')
}

/** One line per command. */
export const commandLines = (list: ReadonlyArray<CliCommand> = commands) =>
  list.map(def => `${def.name}  ${sentence(def.summary.split(/(?<=\.)\s/)[0]!)}`).join('\n')
