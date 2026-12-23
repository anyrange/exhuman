const words = (name: string) =>
  name
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean)

/** Edits between two words, a swap of neighbours counting as one. */
export function distance(a: string, b: string): number {
  let previous: number[] = [],
    row = Array.from({length: b.length + 1}, (_, j) => j)
  for (let i = 1; i <= a.length; i++) {
    const next = [i]
    for (let j = 1; j <= b.length; j++) {
      const same = a[i - 1] === b[j - 1]
      let cost = Math.min(row[j]! + 1, next[j - 1]! + 1, row[j - 1]! + (same ? 0 : 1))
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) cost = Math.min(cost, previous[j - 2]! + 1)
      next.push(cost)
    }
    previous = row
    row = next
  }
  return row[b.length]!
}

const alike = (a: string, b: string): number => {
  if (a === b) return 1
  if (Math.min(a.length, b.length) > 2 && (a.startsWith(b) || b.startsWith(a))) return 0.8
  const share = 1 - distance(a, b) / Math.max(a.length, b.length)
  return share >= 0.6 ? share : 0
}

/** What people call an action, and the word our names use for it. */
const SAME: Readonly<Record<string, string>> = {
  get: 'params',
  show: 'params',
  add: 'set',
  apply: 'set',
  load: 'open',
  create: 'open',
  new: 'open',
  screenshot: 'render',
  snap: 'render',
  image: 'render',
  accessories: 'clothing',
  accessory: 'clothing',
  garment: 'clothing',
  colour: 'color',
}

/** The names closest to a mistyped or guessed one, best first. Empty when nothing is close. */
export function closestNames(name: string, names: ReadonlyArray<string>, limit = 3): string[] {
  const wanted = words(name)
  if (!wanted.length) return []
  const scored = names.map(candidate => {
    const own = words(candidate)
    const best = (word: string) => Math.max(0, ...own.map(other => alike(word, other)))
    const score = wanted.reduce((sum, word) => sum + Math.max(best(word), 0.9 * (SAME[word] ? best(SAME[word]) : 0)), 0)
    const whole = 1 - distance(wanted.join(''), own.join('')) / Math.max(wanted.join('').length, own.join('').length)
    return {candidate, score: Math.max(score / Math.max(wanted.length, own.length), whole)}
  })
  return scored
    .filter(({score}) => score >= 0.5)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map(({candidate}) => candidate)
}
