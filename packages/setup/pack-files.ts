// The files of a character pack by their keys, with the type TypeScript cannot infer for a lookup.
import files from './pack-files.json' with {type: 'json'}
import type {PackFile} from './types.ts'

export const packFiles: Readonly<Record<string, PackFile>> = files

export function packFile(key: string): PackFile {
  const file = Object.hasOwn(packFiles, key) ? packFiles[key] : undefined
  if (!file) throw Error('Unknown package file.')
  return file
}
