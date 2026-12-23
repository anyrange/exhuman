// Prints an object the way a person writes it in a script.
const WIDTH = 96
const PLAIN_KEY = /^[A-Za-z_$][\w$]*$/

const keyOf = (key: string) => (PLAIN_KEY.test(key) ? key : quoted(key))
const quoted = (text: string) => `'${JSON.stringify(text).slice(1, -1).replaceAll('\\"', '"').replaceAll("'", "\\'")}'`

const inline = (value: unknown): string => {
  if (typeof value === 'string') return quoted(value)
  if (Array.isArray(value)) return `[${value.map(inline).join(', ')}]`
  if (typeof value === 'object' && value !== null)
    return `{${Object.entries(value)
      .map(([key, item]) => `${keyOf(key)}: ${inline(item)}`)
      .join(', ')}}`
  return JSON.stringify(value) ?? 'undefined'
}

const print = (value: unknown, indent: string, lead: number): string => {
  const line = inline(value)
  if (typeof value !== 'object' || value === null || indent.length + lead + line.length < WIDTH) return line
  const inner = `${indent}  `
  if (Array.isArray(value)) return `[\n${value.map(item => `${inner}${print(item, inner, 1)},\n`).join('')}${indent}]`
  const lines = Object.entries(value).map(([key, item]) => {
    const name = keyOf(key)
    return `${inner}${name}: ${print(item, inner, name.length + 3)},\n`
  })
  return `{\n${lines.join('')}${indent}}`
}

/** A script that makes this character. */
export const characterSource = (character: Readonly<Record<string, unknown>>): string =>
  `character(${print(character, '', 11)})\n`
