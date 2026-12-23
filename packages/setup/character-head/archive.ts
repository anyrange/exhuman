// Use the same JavaScript compressor on all hosts, as for the body archive.
import {gzipSync} from 'fflate'

export function compressHead(payload: Uint8Array) {
  return gzipSync(payload, {level: 5, mtime: 0})
}
