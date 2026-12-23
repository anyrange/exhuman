// The answer of a command for an agent to read: what most rows of a table have in common is said once.
// Nothing is lost, and it is still JSON. `--json` prints the answer as the contract describes it.
import {readableJson} from './json.ts'

type Row = Readonly<Record<string, unknown>>

/** Shorter tables are not worth a second look at the defaults. */
const ROWS = 5

const isRow = (value: unknown): value is Row => value !== null && typeof value === 'object' && !Array.isArray(value)

/** The value most rows have in each column they all have, when more than half of them have it. */
function commonValues(rows: ReadonlyArray<Row>): Record<string, unknown> {
  const common: Record<string, unknown> = {}
  for (const key of Object.keys(rows[0]!)) {
    if (!rows.every(row => Object.hasOwn(row, key))) continue
    const counts = new Map<string, number>()
    for (const row of rows) {
      const text = JSON.stringify(row[key])
      counts.set(text, (counts.get(text) ?? 0) + 1)
    }
    const [text, count] = [...counts].reduce((best, next) => (next[1] > best[1] ? next : best))
    if (count > rows.length / 2) common[key] = JSON.parse(text)
  }
  return common
}

/** `{controls: [...]}` becomes `{controlsDefaults: {...}, controls: [...]}`: a row lacks what equals its default. */
export function brief(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(brief)
  if (!isRow(value)) return value
  const out: Record<string, unknown> = {}
  for (const [key, item] of Object.entries(value)) {
    const name = `${key}Defaults`
    if (!Array.isArray(item) || item.length < ROWS || !item.every(isRow) || Object.hasOwn(value, name)) {
      out[key] = brief(item)
      continue
    }
    const common = commonValues(item)
    if (!Object.keys(common).length) {
      out[key] = item.map(brief)
      continue
    }
    out[name] = common
    const texts = Object.fromEntries(Object.entries(common).map(([column, shared]) => [column, JSON.stringify(shared)]))
    out[key] = item.map(row =>
      brief(Object.fromEntries(Object.entries(row).filter(([column, cell]) => JSON.stringify(cell) !== texts[column]))),
    )
  }
  return out
}

export const briefText = (value: unknown) => readableJson(brief(JSON.parse(JSON.stringify(value) ?? 'null')), true)
