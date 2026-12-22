let dbPromise: Promise<IDBDatabase> | undefined
function database() {
  dbPromise ??= new Promise((resolve, reject) => {
    const q = indexedDB.open('exhuman.library', 1)
    q.onupgradeneeded = () => {
      for (const key of ['projects', 'assets']) q.result.createObjectStore(key)
    }
    q.onsuccess = () => resolve(q.result)
    q.onerror = () => reject(q.error)
  })
  return dbPromise
}
export async function tx<T>(
  table: string,
  mode: IDBTransactionMode,
  fn: (store: IDBObjectStore, t: IDBTransaction) => IDBRequest<T>,
  extra: string[] = [],
): Promise<T> {
  const db = await database()
  return new Promise<T>((resolve, reject) => {
    const t = db.transaction([table, ...extra], mode),
      q = fn(t.objectStore(table), t)
    t.oncomplete = () => resolve(q.result)
    t.onabort = t.onerror = () => reject(t.error || Error('Cannot access the project library'))
  })
}
