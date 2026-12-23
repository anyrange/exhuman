import {createHash} from 'node:crypto'
import * as Schema from 'effect/Schema'
import {packFile} from './pack-files.ts'
import {repackArchive} from './repack.ts'
import type {Pin} from './types.ts'

/** A converter made other bytes than the release has. */
export class OutputMismatch extends Schema.TaggedError<OutputMismatch>()('OutputMismatch', {
  file: Schema.String,
  /** The platform and architecture, for a report. */
  host: Schema.String,
  received: Schema.Number,
  expected: Schema.Number,
  sha256: Schema.String,
}) {
  override get message() {
    const {file, host, received, expected, sha256} = this
    return `Generated ${file} failed verification on ${host}. Received ${received} bytes, expected ${expected}. SHA-256 ${sha256}. Verified downloads were kept.`
  }
}

const digest = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex')
const matches = (bytes: Uint8Array, pin: Pin) => bytes.length === pin.bytes && digest(bytes) === pin.sha256

/** The bytes if they are the pinned ones, else an `OutputMismatch`. */
export function verifiedBytes<Bytes extends Uint8Array>(file: string, bytes: Bytes, pin: Pin): Bytes {
  if (matches(bytes, pin)) return bytes
  throw new OutputMismatch({
    file,
    host: process.platform + ' ' + process.arch,
    received: bytes.length,
    expected: pin.bytes,
    sha256: digest(bytes),
  })
}

export function verifiedOutput(key: string, data: Buffer): Buffer {
  const pin = packFile(key)
  if (matches(data, pin)) return data
  // The fast path usually succeeds. A different local deflater may have
  // produced the right payload in a different container. Never trust either
  // encoding unless the final bytes exactly match our release.
  let packed: Buffer | undefined
  try {
    packed = repackArchive(key, data)
  } catch {} // Corrupt or oversized stream.
  return packed && matches(packed, pin) ? packed : verifiedBytes(key.split('/').pop() ?? key, data, pin)
}

/** Pairs a script's result files with the outputs they are, each verified. */
export function verifiedOutputs(keys: readonly string[], files: readonly Buffer[]): ReadonlyMap<string, Buffer> {
  return new Map(
    keys.map((key, index) => {
      const file = files[index]
      if (!file) throw Error('The converter did not make ' + key)
      return [key, verifiedOutput(key, file)]
    }),
  )
}
