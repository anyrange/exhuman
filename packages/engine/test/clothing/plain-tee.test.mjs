import test from 'node:test'
import assert from 'node:assert/strict'
import {addGarmentPreset,garmentPresets} from '../../src/clothing/atelier.ts'
import {normalizeWardrobe} from '../../src/clothing/wardrobe.ts'

test('the plain tee is the tour tee at full length, and keeps its preset through a save',()=>{
  assert.deepEqual(garmentPresets.find(p=>p.id==='plainTee'),{id:'plainTee',type:'tourTee',name:'Plain tee',slot:'top'})
  const state={look:{}}
  const tee=addGarmentPreset(state,'plainTee')
  assert.equal(tee.type,'tourTee')
  assert.equal(tee.regions.whole.fit.length,150)
  const tour=addGarmentPreset({look:{}},'tourTee')
  assert.equal(tour.regions.whole.fit.length,100)
  const reopened=normalizeWardrobe(JSON.parse(JSON.stringify(state.wardrobe)))
  assert.equal(reopened.items[0].preset,'plainTee')
  assert.equal(reopened.items[0].regions.whole.fit.length,150)
})
