// Colors by name, for people who say "brown" where a command takes #RRGGBB.
const NAMES: Readonly<Record<string, string>> = {
  black: '#1a1a1a',
  white: '#f5f5f5',
  gray: '#808080',
  grey: '#808080',
  silver: '#c0c0c0',
  charcoal: '#36383d',
  red: '#c0262d',
  crimson: '#a4161a',
  burgundy: '#6d2f3a',
  maroon: '#5c1f27',
  pink: '#f28fb0',
  rose: '#d9777a',
  coral: '#f0745a',
  orange: '#e07b28',
  gold: '#c9a227',
  yellow: '#f2c232',
  mustard: '#c79a2b',
  beige: '#d8c3a5',
  cream: '#f1e8d6',
  ivory: '#f4efe1',
  brown: '#6b4327',
  tan: '#b98a5e',
  chocolate: '#4a2c1a',
  khaki: '#a39567',
  olive: '#6b6b3a',
  green: '#3f7a4a',
  emerald: '#1f7a5a',
  lime: '#8bc34a',
  mint: '#a6dcc0',
  teal: '#2a7f86',
  turquoise: '#3fb8b0',
  cyan: '#3cc3d8',
  blue: '#3b6a8a',
  navy: '#1f2a44',
  purple: '#6a3f8f',
  violet: '#7a5bb5',
  lavender: '#b9a6dc',
  plum: '#5b2a4a',
  magenta: '#c0307f',
}
const HAIR: Readonly<Record<string, string>> = {
  blonde: '#c9a26b',
  blond: '#c9a26b',
  platinum: '#e3d5b8',
  brown: '#5a3825',
  brunette: '#4a2f20',
  auburn: '#7b3b22',
  ginger: '#a5522d',
  red: '#8f3a1e',
  black: '#1a1310',
  gray: '#8d8a86',
  grey: '#8d8a86',
  white: '#dcd8d0',
}
const EYES: Readonly<Record<string, string>> = {
  brown: '#5a3a22',
  hazel: '#8a6a3a',
  green: '#5f7f56',
  blue: '#5b87a8',
  gray: '#7f8b93',
  grey: '#7f8b93',
  amber: '#a8702a',
}

/** The color a name means there: brown hair is darker than a brown coat. */
export function colorNamed(name: string, command = ''): string | undefined {
  const word = name.trim().toLowerCase()
  const table = /^(hair|beard|brows|stubble)\./.test(command) ? HAIR : command === 'eyes.set' ? EYES : NAMES
  return Object.hasOwn(table, word) ? table[word] : Object.hasOwn(NAMES, word) ? NAMES[word] : undefined
}

export const isColorName = (word: string) => [NAMES, HAIR, EYES].some(table => Object.hasOwn(table, word))

/** `7b4731`, `#7B4` and `rgb(123, 71, 49)` as #rrggbb; names too. */
export function readColor(value: unknown, command = ''): string | undefined {
  if (typeof value !== 'string') return undefined
  const text = value.trim()
  const hex = /^#?([0-9a-f]{6})(?:[0-9a-f]{2})?$/i.exec(text)?.[1]
  if (hex) return `#${hex.toLowerCase()}`
  const short = /^#?([0-9a-f]{3})$/i.exec(text)?.[1]
  if (short) return `#${short.toLowerCase().replace(/./g, '$&$&')}`
  const parts = /^rgb\((\d{1,3})[ ,]+(\d{1,3})[ ,]+(\d{1,3})\)$/i.exec(text)?.slice(1).map(Number)
  if (parts?.every(part => part <= 255)) return `#${parts.map(part => part.toString(16).padStart(2, '0')).join('')}`
  return colorNamed(text, command)
}
