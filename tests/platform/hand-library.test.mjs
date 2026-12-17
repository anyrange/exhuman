import {test} from 'node:test'
import assert from 'node:assert/strict'
import {library} from './digit-store.mjs'
import {captureHands} from '../../src/extremities/hand-presets.js'
import {captureFeet} from '../../src/extremities/foot-presets.js'
import {saveHands,listHands,renameHands,deleteHands} from '../../src/platform/hand-library.js'
import {saveFeet,listFeet} from '../../src/platform/foot-library.js'

test('hand recipes coexist with feet, keep separate identities and reject stale or malformed writes',async t=>{
  const data=library(t)
  const foot=await saveFeet('Same name',captureFeet({digits:{toePlates:100}}))
  const hands=captureHands({digits:{left:{middleWidth:6},right:{middleWidth:-5},fingerPlates:100}})
  const original=structuredClone(hands)
  const pending=saveHands('  Same name  ',hands)
  hands.left.digits.middleWidth=-1
  const saved=await pending
  assert.equal(saved.name,foot.name)
  assert.deepEqual(saved.identity,original)
  saved.identity.right.digits.middleWidth=10
  assert.deepEqual((await listHands())[0].identity,original)
  assert.deepEqual(await listFeet(),[foot])
  const row=await renameHands(saved.id,'  My hands ')
  assert.equal(row.name,'My hands')
  assert.deepEqual(row.identity,original)
  await assert.rejects(saveHands('Feet',foot.identity))
  await assert.rejects(saveHands(' ',original))
  await assert.rejects(deleteHands('foot:'+foot.id))
  await assert.rejects(deleteHands(foot.id))
  await assert.rejects(renameHands(row.id,'x'.repeat(65)))
  const future={...row,id:crypto.randomUUID(),identity:{...original,version:2}}
  data.set('hand:'+future.id,future)
  assert.deepEqual(await listHands(),[row])
  await assert.rejects(deleteHands(future.id))
  await assert.rejects(renameHands(future.id,'Overwrite'))
  await deleteHands(row.id)
  await assert.rejects(renameHands(row.id,'Resurrect'))
  assert.deepEqual(await listHands(),[])
  assert.deepEqual(data,new Map([['foot:'+foot.id,foot],['hand:'+future.id,future]]))
})
