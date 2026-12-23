import {createHash} from 'node:crypto'
import {SetupError} from '../character-download.ts'
import files from '../pack-files.json' with {type: 'json'}
import {repackArchive} from './archive.ts'
import type {PackFile} from '../types.ts'

/** How a Python run ended, as `execFile` reports it. */
export interface ProcessFailure {
  killed?: boolean | undefined
  code?: string | number | null | undefined
  stderr?: string | Buffer | undefined
}

const digest = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex')

export function verifiedOutput(key: string, data: Buffer): Buffer {
  if (!Object.hasOwn(files, key)) throw Error('Unknown generated file.')
  const record = (files as Record<string, PackFile>)[key]!
  const matches = (bytes: Uint8Array) => bytes.length === record.bytes && digest(bytes) === record.sha256
  if (matches(data)) return data
  // The fast path usually succeeds. A different local deflater may have
  // produced the right payload in a different container. Never trust either
  // encoding unless the final bytes exactly match our release.
  let packed: Buffer | undefined
  try {
    packed = repackArchive(key, data)
  } catch {} // Corrupt or oversized stream.
  if (packed && matches(packed)) return packed
  throw new SetupError(
    'Generated ' +
      key.split('/').pop() +
      ' failed verification on ' +
      process.platform +
      ' ' +
      process.arch +
      '. Received ' +
      data.length +
      ' bytes, expected ' +
      record.bytes +
      '. SHA-256 ' +
      digest(data) +
      '. Verified downloads were kept.',
  )
}

export function pythonFailure(label: string, error: ProcessFailure) {
  // Do not expose exception text, commands, private paths or job input.
  const reason = error.killed
    ? 'timeout'
    : Number.isInteger(error.code)
      ? 'exit ' + error.code
      : error.code === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER'
        ? 'output too large'
        : 'process error'
  const line = String(error.stderr ?? '').matchAll(/convert\.py", line (\d+)/g)
  const where = Array.from(line).at(-1)?.[1]
  return new SetupError(
    label +
      ' conversion failed on ' +
      process.platform +
      ' ' +
      process.arch +
      ' (Python ' +
      reason +
      (where ? ', converter line ' + where : '') +
      '). Verified downloads were kept.',
  )
}
