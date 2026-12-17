import test from 'node:test'
import assert from 'node:assert/strict'
import {createGarment} from '../../src/clothing/wardrobe.js'
import {garmentTests} from '../../src/clothing/garment-tests.js'

const opening={id:1,kind:'opening',side:'l',region:'leg',point:[.1,.4,0],normal:[0,0,1],
  tangent:[0,1,0],width:.02,length:.05,progress:1,seed:1}

test('history preserves compatible tests and discards only changed or removed baselines',t=>{
  const first=createGarment('stocking',{damageBake:{version:1,chart:1,generator:1,marks:[opening]}})
  const second=createGarment('stocking')
  const wardrobe={items:[first,second],selected:first.id}
  const tests=garmentTests({s:{wardrobe}},{})
  const repaired=tests.session(first),torn=tests.session(second)
  repaired.apply(first,[])
  torn.apply(second,[opening])
  const previous=structuredClone(wardrobe)
  previous.selected=second.id
  previous.items[0].visible=false
  assert.equal(tests.confirmReplace(previous),true)
  tests.clearTests(previous)
  assert.equal(tests.session(previous.items[0]),repaired)
  assert.equal(tests.session(previous.items[1]),torn)

  const prior=globalThis.window
  t.after(()=>{if(prior===undefined)delete globalThis.window;else globalThis.window=prior})
  let accepted=false
  globalThis.window={confirm:()=>accepted}
  delete previous.items[0].damageBake
  assert.equal(tests.confirmReplace(previous),false)
  assert.equal(tests.session(first),repaired)
  accepted=true
  assert.equal(tests.confirmReplace(previous),true)
  const undo=tests.clearTests(previous)
  assert.equal(tests.hasDraft(first.id),false)
  assert.equal(tests.hasDraft(second.id),true)
  undo()
  assert.equal(tests.session(first),repaired)
  assert.deepEqual(repaired.marks,[])
  assert.equal(tests.hasDraft({items:[first]}),true)

  // Switching projects starts a separate session even if garment IDs match.
  const rollback=tests.clearTests()
  assert.equal(tests.hasDraft(),false)
  assert.notEqual(tests.session(first),repaired)
  rollback()
  assert.equal(tests.session(first),repaired)
  assert.equal(tests.session(second),torn)
})
