/** Rows this long still read as one line. Longer values are broken over several. */
const LINE = 240

/**
 * JSON indented like `JSON.stringify(value, null, 2)`, with every short list or object on one line:
 * a table of controls takes half the characters and one line per control.
 */
export function readableJson(value: unknown): string {
  return write(JSON.parse(JSON.stringify(value) ?? 'null'), '')
}

function write(value: unknown, indent: string): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value)
  const line = JSON.stringify(value)
  if (line.length <= LINE && (indent || Array.isArray(value)) && !nested(value)) return line
  const inner = indent + '  '
  const [open, close] = Array.isArray(value) ? '[]' : '{}'
  const parts = Array.isArray(value)
    ? value.map(item => inner + write(item, inner))
    : Object.entries(value).map(([key, item]) => `${inner}${JSON.stringify(key)}: ${write(item, inner)}`)
  return parts.length ? `${open}\n${parts.join(',\n')}\n${indent}${close}` : `${open}${close}`
}

/** Whether a value holds rows of its own, which read better one per line. */
const nested = (value: object): boolean =>
  Object.values(value).some(item => item !== null && typeof item === 'object' && Object.values(item).some(isObject))

const isObject = (value: unknown): boolean => value !== null && typeof value === 'object'
