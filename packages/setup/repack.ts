// Match the original zlib wire format even on hosts with a different deflater.
// This module is bundled into Companion, never loaded from the package cache.
import {gzip} from 'pako'
import {gunzipSync} from 'node:zlib'
type Level = 2 | 4 | 5 | 6 | 7 | 9

export function packArchive(raw: Uint8Array, level: Level) {
  const bytes = Buffer.from(gzip(raw, {level}))
  bytes[9] = 19 // Producer byte in the original release.
  return bytes
}

// Only for newly generated files. The caller still checks the full result
// against the original byte count and SHA-256 before it can be installed.
export function repackArchive(key: string, data: Buffer): Buffer | undefined {
  const repack = (bytes: Uint8Array, level: Level) =>
    packArchive(gunzipSync(bytes, {maxOutputLength: 48 * 1024 * 1024}), level)
  if (key === 'Tables/posing/solver-data.js') {
    const text = data.toString('utf8')
    const marker = '\nexport const packed="'
    const start = text.lastIndexOf(marker)
    if (start < 0 || !text.endsWith('"\n')) return
    const prefix = text.slice(0, start + marker.length)
    const packed = repack(Buffer.from(text.slice(prefix.length, -2), 'base64'), 9)
    return Buffer.from(prefix + packed.toString('base64') + '"\n')
  }
  if (data[0] !== 31 || data[1] !== 139) return
  if (key.startsWith('Runtime/epic/eyes/')) return repack(data, 4)
  if (key.startsWith('Runtime/epic/makeup/')) return repack(data, 6)
  const level = (
    {
      'Runtime/posing/skin-v1.bin': 6,
      'Runtime/head/conform-v1.bin': 2,
      'Runtime/head/dental-model.bin': 5,
      'Runtime/presets/regions-v1.bin': 6,
      'Runtime/dna/assembly-v1.bin': 7,
      'Runtime/dna/face-v1.bin': 7,
      'Runtime/epic/state-lods.bin': 7,
    } as Record<string, Level>
  )[key]
  if (level) return repack(data, level)
}
