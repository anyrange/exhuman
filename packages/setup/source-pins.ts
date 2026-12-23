// The publisher files by their names, with the type TypeScript cannot infer for a lookup.
import pins from './character-pins.json' with {type: 'json'}
import type {PinnedSource} from './types.ts'

export const sourcePins: Readonly<Record<string, PinnedSource>> = pins.inputs

export function sourcePin(name: string): PinnedSource {
  const pin = Object.hasOwn(sourcePins, name) ? sourcePins[name] : undefined
  if (!pin) throw Error('Unknown publisher file.')
  return pin
}
