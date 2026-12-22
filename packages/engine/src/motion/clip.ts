// Sample face curves and blend bone transforms in DNA axes.
import {gunzipSync} from 'fflate'
import {readRuntime} from '../epic/package-reader.ts'
import epicTables from '../epic/tables.ts'
import type {ClipChannelMeta, ClipMeta, PlayableClip} from '../types/motion.ts'
const catalog = epicTables['motion/catalog.json']
export const clips = catalog.clips
export const labelOfClip = (id: string): string => id
export const clipGroups = [['Built in', Object.keys(clips)]]
const promises = new Map<string, Promise<PlayableClip>>()
const check = (ok: unknown): void => {
  if (!ok) throw Error('Damaged preview track. Refresh the editor to try again.')
}
function read(buffer: Uint8Array, id: string): PlayableClip {
  const raw = gunzipSync(buffer)
  const view = new DataView(raw.buffer, raw.byteOffset, raw.byteLength)
  check(view.getUint32(0, false) === 0x464d4f31)
  const len = view.getUint32(4, true)
  const meta: ClipMeta = JSON.parse(new TextDecoder().decode(raw.subarray(8, 8 + len)))
  check(meta.id === id)
  let offset = 8 + Math.ceil(len / 4) * 4
  function floats(n: number): Float32Array {
    check(n >= 0 && n % 1 === 0 && offset + n * 4 <= raw.length)
    const a = new Float32Array(raw.buffer, raw.byteOffset + offset, n)
    offset += n * 4
    return a
  }
  function channel(count: number, stride: number, ids: number[], {fps, frames}: ClipChannelMeta) {
    const initial = floats(count * stride)
    const width = ids.length * stride,
      keys = floats(width * frames)
    check(fps > 0 && frames > 0 && ids.every(x => Number.isInteger(x) && x >= 0 && x < count))
    function sample(time: number, out: Float32Array): Float32Array {
      const t = Math.min(Math.max(time * fps, 0), frames - 1)
      const lo = Math.floor(t),
        hi = Math.min(lo + 1, frames - 1)
      const f = t - lo
      out.set(initial)
      let j = lo * width,
        k = hi * width
      for (let i = 0; i < ids.length; i++) {
        const p = ids[i] * stride
        for (let a = 0; a < stride; a++, j++, k++) out[p + a] = keys[j] + f * (keys[k] - keys[j])
        if (stride === 4 && f) {
          // Shortest hemisphere already chosen at pack time. FTransform
          // linearly interpolates quaternion components then normalizes.
          const norm = 1 / Math.sqrt(out[p] ** 2 + out[p + 1] ** 2 + out[p + 2] ** 2 + out[p + 3] ** 2)
          for (let a = 0; a < 4; a++) out[p + a] *= norm
        }
      }
      return out
    }
    return sample
  }
  const {face, body} = meta
  const r = body && channel(342, 4, body.r, body)
  const t = body && channel(342, 3, body.t, body)
  const s = body && channel(342, 3, body.s, body)
  const count = face.ids.length
  const curves = channel(count, 1, face.values, face)
  check(face.ids.every(x => Number.isInteger(x) && x >= 0 && x < 251))
  check(offset === raw.byteLength)
  // A sampler owns its temporary arrays. Multiple stages may share one
  // immutable clip, including a comparison or an offline export.
  function sampler({independent = false}: {independent?: boolean} = {}) {
    const raw = new Float32Array(263),
      buffer = new Float32Array(count)
    const rotations = new Float32Array(342 * 4),
      translations = new Float32Array(342 * 3),
      scales = new Float32Array(342 * 3)
    const out = {raw, rotations, translations, scales}
    return function sample(time: number) {
      if (!Number.isFinite(time)) throw Error('Invalid animation time')
      // The scrub limit comes from the primary sequence. Its companion
      // sometimes ends a few keys earlier or later.
      // Independent selections use the keys of each source track up to its
      // own final frame. The paired player supplies the primary clip limit.
      time = Math.max(0, independent ? time : Math.min(time, clips[id].length))
      if (body) {
        r!(time, rotations)
        t!(time, translations)
        s!(time, scales)
      }
      curves(time, buffer)
      raw.fill(0)
      for (let j = 0; j < count; j++) raw[face.ids[j]] = Math.max(0, Math.min(1, buffer[j]))
      return out
    }
  }
  return {...clips[id], ...meta, sampler}
}
export async function readClip(id: string, bytes: ArrayBuffer | Uint8Array<ArrayBuffer>): Promise<PlayableClip> {
  if (!Object.hasOwn(clips, id)) throw Error('Unknown preview track')
  check(bytes.byteLength === clips[id].bytes)
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))
  check(Array.from(hash, v => v.toString(16).padStart(2, '0')).join('') === clips[id].sha256)
  return read(
    new Uint8Array(
      (bytes as Uint8Array<ArrayBuffer>).buffer ?? bytes,
      (bytes as Uint8Array).byteOffset || 0,
      bytes.byteLength,
    ),
    id,
  )
}
export function loadClip(id: string): Promise<PlayableClip> {
  if (!Object.hasOwn(clips, id)) throw Error('Unknown preview track')
  if (!promises.has(id)) {
    const job = readRuntime('motion/' + id + '.fmo')
      .then(bytes => readClip(id, bytes))
      .catch(e => {
        promises.delete(id)
        throw e
      })
    promises.set(id, job)
    if (promises.size > 5) promises.delete(promises.keys().next().value!)
  }
  return promises.get(id)!
}
