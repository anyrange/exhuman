// Long takes have a separate bounded cache so they cannot evict the
// artist's short dynamic loops. Each section commits atomically.
import {lockMotionLength, packLockMotion, unpackLockMotion} from '../hair-studio/locks/codec.ts'
import {validFan, validFans} from './preview-fan.ts'
import {validKnitTrack} from './preview-layout.ts'
import type {
  PackedTrack,
  PreviewKey,
  PreviewTrack,
  StreamLocks,
  StreamPage,
  StreamRow,
  StreamTrackRow,
} from '../types/B12.ts'

const limit = 8 * 1024 ** 3
function size(value: unknown): number {
  if (!value || typeof value !== 'object') return 0
  if (ArrayBuffer.isView(value)) return value.byteLength
  return Object.values(value).reduce((sum: number, x) => sum + size(x), 0)
}
function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open('forma.seated-preview', 1)
    req.onupgradeneeded = () => {
      req.result.createObjectStore('pages')
      req.result.createObjectStore('sizes')
    }
    req.onsuccess = () => resolve(req.result)
    req.onblocked = req.onerror = () => reject(Error('Preview storage unavailable'))
  })
}
// Quantize each position stream to 0.05 mm, falling back to the source
// representation for data outside a normal seated model's bounds.
function pack(p: Float32Array): Float32Array | Int16Array {
  const values = new Int16Array(p.length)
  for (let i = 0; i < p.length; i++) {
    const value = Math.round((p[i] - (i % 3 === 1 ? 0.8 : 0)) * 20000)
    if (!Number.isFinite(value) || Math.abs(value) > 32767) return p
    values[i] = value
  }
  return values
}
function unpack(p: Float32Array | Int16Array, target?: Float32Array): Float32Array {
  if (!(p instanceof Int16Array)) return p
  const values = target ?? new Float32Array(p.length)
  for (let i = 0; i < p.length; i++) values[i] = p[i] / 20000 + (i % 3 === 1 ? 0.8 : 0)
  return values
}
function bodyRecord({samples, layouts}: PreviewTrack, canonical: boolean): PackedTrack {
  return {
    samples: samples.map(s => {
      const positions = s.positions.map(p => {
        const encoded = pack(p)
        if (canonical) unpack(encoded, p)
        return encoded
      })
      const key = {...s, positions}
      if (canonical) {
        delete key.motion
        delete key.support
      }
      delete key.fan
      return key
    }),
    layouts,
  }
}

// Fit locks against precisely the same dressed surfaces on first build
// and on a later hair-only rebuild. These arrays belong to the section
// worker, never the editor's actor or the original animation.
export function prepareStreamBody(data: StreamPage): void {
  if (!data.bodyCached) data.packedBody = bodyRecord(data, true)
}

// The cold display consumes the same quantized motion as a reopened page.
// Quantization only touches display copies. The full precision state and
// the exact terminal support field continue into the next solver interval.
export function packStreamHair({samples}: PreviewTrack, rig: unknown): Int16Array[] {
  return samples.map(({motion}) => {
    const packet = packLockMotion(motion, rig)
    unpackLockMotion(packet, motion)
    return packet
  })
}
export function sittingCache(key: string, hair: string | undefined, budget = limit) {
  let offline = false,
    reusable = 0
  async function transaction(
    mode: IDBTransactionMode,
    fn: (pages: IDBObjectStore, sizes: IDBObjectStore) => IDBRequest | undefined,
  ) {
    if (offline) return
    let db: IDBDatabase | undefined
    try {
      db = await open()
      const tx = db.transaction(['pages', 'sizes'], mode)
      const result = fn(tx.objectStore('pages'), tx.objectStore('sizes'))
      await new Promise((resolve, reject) => {
        tx.oncomplete = resolve
        tx.onabort = () => reject(tx.error)
      })
      return result?.result
    } catch (error) {
      console.warn('Using in-memory seated preview', error)
      offline = true
    } finally {
      db?.close()
    }
  }
  return {
    get offline() {
      return offline
    },
    get reusable() {
      return reusable
    },
    async coverage(anchored = false) {
      const rows: StreamRow[] = (await transaction('readonly', (_, sizes) => sizes.getAll())) ?? []
      const own = rows.filter(row => row.key === key)
      // Another hairstyle can use the body pages but still owns its own
      // motion and checkpoints. Count each matching body exactly once.
      const present = new Map<number, number>()
      reusable = 0
      for (const row of own) {
        const track = (hair && row.tracks?.find(t => t.key === hair)) as StreamTrackRow | undefined
        const bytes = (row.bodyBytes ?? row.bytes) + (track?.bytes ?? 0)
        reusable += bytes
        if (!hair || (track && (!anchored || track.anchored))) present.set(row.id, bytes)
      }
      return present
    },
    async room() {
      try {
        const {quota, usage} = await navigator.storage.estimate()
        return Math.min(limit, Math.max(0, quota! - usage!) * 0.85)
      } catch {
        return limit
      }
    },
    limit: budget,
    async checkpoint(id: number) {
      const value = await transaction('readonly', pages => pages.get([key, id, 'hair', hair!]))
      if (value?.hair === hair) return value.checkpoint
    },
    async read(id: number, withHair = true): Promise<StreamPage | undefined> {
      let locks: IDBRequest | undefined
      const value = await transaction('readonly', pages => {
        if (hair && withHair) locks = pages.get([key, id, 'hair', hair])
        return pages.get([key, id])
      })
      if (!value?.samples?.length || !value.layouts?.length || !validKnitTrack(value.samples, value.layouts)) return
      for (const sample of value.samples)
        sample.positions = sample.positions.map((p: Float32Array | Int16Array) => unpack(p))
      if (hair) {
        value.bodyCached = true
        const page = locks?.result
        if (
          page?.hair === hair &&
          page.checkpoint &&
          page.motion?.length === value.samples.length &&
          page.support?.length === value.samples.length
        ) {
          // A truncated track must not attach even its first key. Return
          // only the dressed body so the missing hair can be rebuilt.
          if (
            page.fan !== undefined &&
            (!Array.isArray(page.fan) ||
              page.fan.length !== value.samples.length ||
              page.motion.some((packet: Int16Array, i: number) => !validFan(page.fan[i], lockMotionLength(packet))))
          )
            return value
          value.checkpoint = page.checkpoint
          value.samples.forEach((s: PreviewKey, i: number) => {
            // @ts-expect-error hair-studio/locks/codec.ts (B15) is untyped: unpackLockMotion's target has no default
            s.motion = unpackLockMotion(page.motion[i])
            s.support = page.support[i]
            if (page.fan) s.fan = page.fan[i]
          })
        }
      }
      return value
    },
    async write(
      id: number,
      {samples, layouts, checkpoint, bodyCached, packedBody, packedMotion}: StreamPage,
      protect = false,
      rebuild = false,
    ): Promise<{bytes: number | undefined; trimmed: number[]} | undefined> {
      if (offline) return
      // An older parked decoder can resume while a replacement is baking.
      // Keep tracks keyed by fit, and never downgrade an anchored page
      // with the result of a cold seek from a different worker.
      const locks: StreamLocks | '' | undefined = hair && {
        hair,
        checkpoint,
        motion: packedMotion,
        support: samples.map(s => s.support),
      }
      if (locks) {
        if (!validFans(samples)) throw Error('Invalid lock fan track')
        if (samples[0]?.fan) {
          if (
            packedMotion?.length !== samples.length ||
            packedMotion.some(p => lockMotionLength(p) !== samples[0].motion!.length)
          )
            throw Error('Lock fan does not match motion packet')
          locks.fan = samples.map(s => s.fan)
        }
      }
      const hairBytes = size(locks)
      let data = bodyCached ? null : (packedBody ?? bodyRecord({samples, layouts}, !!hair)),
        bytes: number | undefined
      let trimmed: number[] = []
      let accepted = true
      await transaction('readwrite', (pages, sizes) => {
        const all: IDBRequest<StreamRow[]> = sizes.getAll()
        all.onsuccess = () => {
          const old = all.result.find(row => row.key === key && row.id === id)
          const match = (hair && old?.tracks?.find(t => t.key === hair)) as StreamTrackRow | undefined
          if (match?.anchored && !checkpoint?.anchored && !rebuild) {
            bytes = old!.bodyBytes + match.bytes
            return
          }
          let bodyBytes = bodyCached && !rebuild && old?.bodyBytes
          if (!bodyBytes) {
            data ??= bodyRecord({samples, layouts}, !!hair)
            bodyBytes = size(data)
          }
          const saved = Date.now()
          bytes = bodyBytes + hairBytes
          const prior = old?.tracks?.filter(t => t.key !== hair) ?? []
          const tracks = rebuild ? [] : prior
          if (hair) tracks.unshift({key: hair, bytes: hairBytes, saved, anchored: !!checkpoint!.anchored})
          const row = {
            key,
            id,
            bodyBytes,
            saved,
            tracks,
            bytes: bodyBytes + tracks.reduce((sum, t) => sum + t.bytes, 0),
          }
          const others = all.result.filter(r => r !== old)
          let excess = row.bytes + others.reduce((sum, r) => sum + r.bytes, 0) - budget
          // Protect the requested take. First remove unrelated takes and
          // stale variants. A full bake must fit without evicting itself.
          const pagesToDrop: StreamRow[] = [],
            tracksToDrop: [string, number, string, string][] = [],
            edited = new Set<StreamRow>()
          if (rebuild) for (const t of prior) tracksToDrop.push([key, id, 'hair', t.key])
          if (excess > 0) others.sort((a, b) => a.saved - b.saved)
          for (const r of others) {
            if (excess <= 0) break
            if (r.key === key) continue
            pagesToDrop.push(r)
            excess -= r.bytes
          }
          if (excess > 0) {
            const variants = [row, ...others.filter(r => r.key === key)].flatMap(r =>
              (r.tracks ?? []).filter(t => t.key !== hair).map(t => ({r, t})),
            )
            for (const {r, t} of variants.sort((a, b) => a.t.saved - b.t.saved)) {
              if (excess <= 0) break
              r.tracks!.splice(r.tracks!.indexOf(t), 1)
              r.bytes -= t.bytes
              excess -= t.bytes
              tracksToDrop.push([key, r.id, 'hair', t.key])
              edited.add(r)
            }
          }
          if (!protect)
            for (const r of others) {
              if (excess <= 0) break
              if (r.key !== key) continue
              pagesToDrop.push(r)
              excess -= r.bytes
              trimmed.push(r.id)
            }
          if (excess > 0) {
            accepted = false
            return
          }
          for (const k of tracksToDrop) pages.delete(k)
          for (const r of pagesToDrop) {
            edited.delete(r)
            pages.delete([r.key, r.id])
            sizes.delete([r.key, r.id])
            if (r.hair) pages.delete([r.key, r.id, 'hair'])
            for (const t of r.tracks ?? []) pages.delete([r.key, r.id, 'hair', t.key])
          }
          for (const r of edited) if (r !== row) sizes.put(r, [key, r.id])
          if (data) pages.put(data, [key, id])
          if (locks) pages.put(locks, [key, id, 'hair', hair!])
          sizes.put(row, [key, id])
        }
      })
      if (accepted && !offline) return {bytes, trimmed}
    },
  }
}
