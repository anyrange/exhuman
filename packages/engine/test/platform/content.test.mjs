import test from 'node:test'
import assert from 'node:assert/strict'
import {libraryItems} from '../../../setup/content-catalog.mjs'
import {starter} from '../../src/content/starter.ts'
import {names} from '../../src/app/studio-presets.ts'
import {presets} from '../../src/head/catalog.ts'

test('starter IDs and the independently versioned Humanoit library stay consistent',()=>{
  assert.equal(names.asian,'Petite')
  assert.equal(presets.neutral.label,'Neutral')
  assert.deepEqual(starter.feet.map(f=>f.id),['defined-instep','soft-porcelain','forefoot-contact'])
  assert.deepEqual(starter.hands.map(h=>h.id),['tapered-almond'])
  assert.ok(starter.hands.every(h=>h.name&&h.identity.version===1))
  assert.ok(starter.feet.every(f=>f.name&&f.identity.version===1))
  const ids=new Set(starter.garments.map(g=>g.id))
  assert.equal(ids.size,starter.garments.length)
  assert.deepEqual(starter.bodies[0].outfit,['sandShorts','sandTop'])
  for(const id of starter.bodies[0].outfit)assert.ok(ids.has(id))
  const reserved=new Set(['procedural'])
  for(const item of libraryItems){
    assert.ok(/^[a-z0-9-]{1,80}$/.test(item.id))
    if(item.kind==='skin')assert.equal(item.keys.length,3)
    for(const id of item.kind==='skin'?[item.id,item.id+'-gray']:[item.id]){
      assert.ok(!reserved.has(id),'Duplicate library ID '+id)
      reserved.add(id)
    }
  }
  assert.equal(libraryItems.find(item=>item.id==='porcelain').keys.length,3)
})
