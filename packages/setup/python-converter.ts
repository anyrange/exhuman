// How a group of character files is made by one of the Python converters. A converter module says what to
// run and how to read the result; services/Python.ts runs it and services/PackageStore.ts writes files.
import {lstat} from 'node:fs/promises'
import {sourcePin} from './source-pins.ts'
import type {Paths, Pin} from './types.ts'

export interface PythonRun {
  /** What it does, for the person watching. */
  readonly step: string
  readonly script: string
  readonly args?: readonly string[]
  /** Sent to its standard input. Private paths travel here and not on the command line. */
  readonly input?: string
  /** Files it finds in its working folder, which is otherwise empty. */
  readonly files?: Readonly<Record<string, Uint8Array>>
  /** Puts a verified copy of the texture decoder in that folder. */
  readonly decoder?: boolean
  /** Names of the files it leaves there. */
  readonly results?: readonly string[]
  readonly timeout: number
  /** The most it may print, in bytes. */
  readonly maxOutput?: number
}

export interface PythonResult {
  readonly stdout: Buffer
  /** The contents of `results`, in their order. */
  readonly files: readonly Buffer[]
}

export interface ConverterInput {
  /** Verified publisher files by name. */
  readonly sources: Paths
  /** The installed body model. Only for a converter that `needsBody`. */
  readonly body: Buffer | undefined
}

export interface PythonConverter {
  readonly preparing?: string
  readonly checking?: string
  readonly needsBody?: boolean
  readonly runs: (input: ConverterInput) => Promise<readonly PythonRun[]>
  /** The pack files, each verified against its pin. */
  readonly outputs: (results: readonly PythonResult[], input: ConverterInput) => Promise<ReadonlyMap<string, Buffer>>
}

export interface PinnedInput extends Pin {
  readonly path: string
}

/**
 * The publisher files a converter reads. It passes their digests on: the script checks the bytes it is
 * about to decode, not only this process before it.
 */
export async function pinnedInputs(names: readonly string[], sources: Paths): Promise<Record<string, PinnedInput>> {
  const inputs: Record<string, PinnedInput> = {}
  for (const name of names) {
    const {bytes, sha256} = sourcePin(name)
    const path = sources[name]
    if (!path) throw Error('Missing converter input ' + name)
    const info = await lstat(path)
    if (!info.isFile() || info.size !== bytes) throw Error('Invalid converter input ' + name)
    inputs[name] = {path, bytes, sha256}
  }
  return inputs
}

/** The form some scripts read: `[path, bytes, sha256]` by name. */
export const asRows = (inputs: Readonly<Record<string, PinnedInput>>) =>
  Object.fromEntries(Object.entries(inputs).map(([name, {path, bytes, sha256}]) => [name, [path, bytes, sha256]]))

/** The names of the files a script leaves for these outputs: '0', '1', and so on. */
export const numbered = (outputs: readonly string[]) => outputs.map((_, index) => String(index))
