// How a change is told: one short line.

const short = (text: string, most: number) => (text.length > most ? `${text.slice(0, most - 3)}...` : text)

/** A value as a person would write it. */
export const told = (value: unknown): string => {
  if (value === undefined || value === null) return 'none'
  if (typeof value === 'number') return String(Math.round(value * 1000) / 1000)
  if (typeof value === 'string') return value === '' ? '""' : value
  if (Array.isArray(value)) return `[${value.map(told).join(', ')}]`
  if (typeof value === 'object')
    return `{${Object.entries(value)
      .map(([key, item]) => `${key}: ${told(item)}`)
      .join(', ')}}`
  return String(value)
}

/** `body.waist: 70 → 64`; without `from`, what it is now. */
export const changeLine = (path: string, from: unknown, to: unknown): string =>
  short(from === undefined ? `${path}: ${told(to)}` : `${path}: ${told(from)} → ${told(to)}`, 160)

/** A command that ran: `hair.color color=#3b2417`. */
export const editLine = (command: string, input: unknown): string => {
  const options =
    typeof input === 'object' && input !== null
      ? Object.entries(input).map(([key, value]) => ` ${key}=${told(value)}`)
      : []
  return short(command + options.join(''), 120)
}
