import type {LockBake, LockCacheGeometryRow, LockCacheUsageRow} from '../../types/hair-locks.ts'

// Disposable geometry only. Never open the project, hairstyle or motion databases.
const capacity = 128 * 1024 * 1024
const maxEntries = 12

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    let blocked = false
    const request = indexedDB.open('exhuman.hair-locks', 1)
    request.onupgradeneeded = () => {
      request.result.createObjectStore('usage')
      request.result.createObjectStore('geometry')
    }
    request.onerror = () => reject(request.error)
    request.onblocked = () => {
      blocked = true
      reject(Error('Hair cache is blocked'))
    }
    request.onsuccess = () => (blocked ? request.result.close() : resolve(request.result))
  })
}

async function transaction<T = void>(
  run: (usage: IDBObjectStore, geometry: IDBObjectStore) => IDBRequest<T> | void,
): Promise<T> {
  const db = await open()
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(['usage', 'geometry'], 'readwrite')
      tx.onabort = () => reject(tx.error || Error('Hair cache write failed'))
      try {
        const result = run(tx.objectStore('usage'), tx.objectStore('geometry'))
        tx.oncomplete = () => resolve(result?.result as T)
      } catch (error) {
        tx.abort()
        reject(error)
      }
    })
  } finally {
    db.close()
  }
}

// Atlas, frame and cluster data contain shared references. Count each backing
// buffer once for both the transfer list and the storage budget.
export function bakeStorage(value: unknown): {buffers: ArrayBuffer[]; bytes: number} {
  const seen = new Set<object>(),
    buffers: ArrayBuffer[] = []
  let bytes = 0
  function visit(v: unknown): void {
    if (v == null) return
    if (typeof v !== 'object') {
      bytes += typeof v === 'string' ? v.length * 2 : 8
      return
    }
    if (ArrayBuffer.isView(v)) v = v.buffer
    if (seen.has(v as object)) return
    seen.add(v as object)
    if (v instanceof ArrayBuffer) {
      bytes += v.byteLength
      buffers.push(v)
    } else {
      bytes += 32
      for (const child of Array.isArray(v) ? v : Object.values(v as Record<string, unknown>)) visit(child)
    }
  }
  visit(value)
  return {buffers, bytes}
}

export async function loadLocks(key: string): Promise<LockBake | undefined> {
  const row = await transaction<LockCacheGeometryRow | undefined>((usage, geometry) => {
    const read = geometry.get(key) as IDBRequest<LockCacheGeometryRow | undefined>
    read.onsuccess = () => {
      if (read.result) usage.put({key, bytes: read.result.bytes, time: Date.now()}, key)
    }
    return read
  })
  return row?.bake
}

// The directory is tiny, so scan it without ever reading unrelated atlases.
// Publication and eviction commit together. A quota error rolls both back.
export function expiredLocks(rows: LockCacheUsageRow[], key: string, bytes: number): string[] {
  let used = bytes,
    count = 1
  const expired: string[] = []
  for (const row of rows.sort((a, b) => b.time - a.time)) {
    if (row.key === key) continue
    used += row.bytes
    if (++count > maxEntries || used > capacity) expired.push(row.key)
  }
  return expired
}

export async function saveLocks(key: string, bake: LockBake, bytes: number): Promise<void> {
  if (bytes > capacity) throw Error('Hairstyle exceeds the lock cache budget')
  await transaction((usage, geometry) => {
    const rows = usage.getAll() as IDBRequest<LockCacheUsageRow[]>
    rows.onsuccess = () => {
      for (const id of expiredLocks(rows.result, key, bytes)) {
        usage.delete(id)
        geometry.delete(id)
      }
    }
    geometry.put({bake, bytes}, key)
    usage.put({key, bytes, time: Date.now()}, key)
  })
}
