import {readRuntime} from '../epic/package-reader.ts'
// Only load a lossless source record if an export can use it. The lighter
// library snapshots quantize face detail and omit a few archive-only fields.
import {gunzipSync} from 'fflate'
import hashes from './sources.json' with {type: 'json'}
const known = new Map(
  Object.entries(hashes as Record<string, string>).map(([name, id]): [string, string] => [id, name]),
)
export const originalName = (id: string, kind: string): string | null => {
  const name = known.get(id)
  return name?.endsWith('.' + kind) ? name.slice(0, -kind.length - 1) : null
}
export async function fingerprint(data: BufferSource): Promise<string> {
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', data))
  return Array.from(hash, v => v.toString(16).padStart(2, '0')).join('')
}
export async function originalBytes(preset: string | null | undefined, type: string): Promise<Uint8Array | null> {
  if (!preset?.startsWith('ue:')) return null
  const file = preset.slice(3) + '.' + type
  if (!Object.hasOwn(hashes, file)) return null
  const key = 'presets/states/' + file + '.gz'
  const raw = await readRuntime(key)
  // Vite serves .gz with Content-Encoding. Some static hosts and the
  // local verification tools serve the compressed bytes verbatim.
  const bytes = raw[0] === 31 && raw[1] === 139 ? gunzipSync(raw) : raw
  if ((await fingerprint(bytes)) !== (hashes as Record<string, string>)[file])
    throw Error('Incorrect Creator state revision · ' + file)
  return bytes
}
