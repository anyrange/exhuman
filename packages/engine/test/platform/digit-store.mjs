import assert from 'node:assert/strict'

// Exercise the editor's shared IndexedDB transaction adapter with synthetic
// data. Reads and writes clone rows, and read callbacks can enqueue a write.
export function library(t){
  const data=new Map()
  function transaction(tables,mode){
    assert.deepEqual(tables,['assets'])
    const store={
      add(value,key){assert.ok(!data.has(key));return this.put(value,key)},
      put(value,key){assert.equal(mode,'readwrite');data.set(key,structuredClone(value));return {}},
      delete(key){assert.equal(mode,'readwrite');data.delete(key)},
      get(key){
        const req={result:structuredClone(data.get(key))}
        fire=()=>req.onsuccess()
        return req
      },
      openCursor({lower,upper}){
        const req={}
        const entries=[...data].filter(([key])=>lower<=key&&key<=upper)
        fire=()=>{
          const entry=entries.shift()
          req.result=entry&&{key:entry[0],value:structuredClone(entry[1]),continue:fire}
          req.onsuccess()
        }
        return req
      }
    }
    let fire
    const tx={objectStore:()=>store}
    queueMicrotask(()=>{fire?.();tx.oncomplete()})
    return tx
  }
  globalThis.IDBKeyRange={bound:(lower,upper)=>({lower,upper})}
  globalThis.indexedDB={open(){
    const req={result:{transaction}}
    queueMicrotask(()=>req.onsuccess())
    return req
  }}
  t.after(()=>{delete globalThis.indexedDB;delete globalThis.IDBKeyRange})
  return data
}
