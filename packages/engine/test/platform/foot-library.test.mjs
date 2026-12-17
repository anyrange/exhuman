import {test} from 'node:test'
import assert from 'node:assert/strict'
import {library} from './digit-store.mjs'
import {captureFeet} from '../../src/extremities/foot-presets.js'
import {saveFeet,listFeet,renameFeet,deleteFeet} from '../../src/platform/foot-library.js'

const sample=()=>captureFeet({engine:'epic',digits:{left:{bigtoeLength:5},right:{bigtoeLength:-5}},look:{}})

test('custom foot identities share the browser library and isolate other recipes',async t=>{
  const data=library(t)
  const before={name:'Unrelated',updated:1}
  data.set('face:kept',before)
  const feet=sample(),pending=saveFeet('  Asymmetric  ',feet)
  feet.left.digits.bigtoeLength=9
  const saved=await pending
  assert.equal(saved.name,'Asymmetric')
  assert.deepEqual(saved.identity,sample())
  saved.identity.left.digits.bigtoeLength=8
  const [loaded]=await listFeet()
  assert.deepEqual(loaded.identity,sample())
  const other=await saveFeet(loaded.name,loaded.identity)
  assert.notEqual(other.id,saved.id)
  const renamed=await renameFeet(saved.id,'  New name  ')
  assert.equal(renamed.name,'New name')
  assert.deepEqual(renamed.identity,sample())
  assert.deepEqual((await listFeet()).find(row=>row.id===saved.id),renamed)
  await deleteFeet(saved.id)
  await assert.rejects(renameFeet(saved.id,'Resurrect'),/no longer/)
  assert.deepEqual(await listFeet(),[other])
  await assert.rejects(saveFeet(' ',sample()),/name/)
  await assert.rejects(renameFeet(other.id,'X'.repeat(65)),/name/)
  await assert.rejects(deleteFeet('face:kept'),/ID/)
  await assert.rejects(deleteFeet('defined-instep'),/ID/)
  await assert.rejects(saveFeet('Future',{...sample(),version:99}))
  const future=crypto.randomUUID()
  data.set('foot:'+future,{...other,id:future,identity:{...sample(),version:99}})
  data.set('foot:'+crypto.randomUUID(),{...other,name:'Mismatched key'})
  const snapshot=structuredClone(data)
  assert.deepEqual(await listFeet(),[other])
  await assert.rejects(renameFeet(future,'Rewrite'))
  await assert.rejects(deleteFeet(future))
  assert.deepEqual(data,snapshot)
  assert.equal(data.size,4)
  assert.equal(data.get('face:kept'),before)
})
