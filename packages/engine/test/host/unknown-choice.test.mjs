import test from 'node:test'
import assert from 'node:assert/strict'
import {unknownChoice} from '../../src/commands/controls.ts'
import {garmentNotes} from '../../src/commands/garment-notes.ts'

const garments=Object.entries(garmentNotes).map(([id,about])=>({id,about}))

test('a guessed garment is answered with the ones it describes',()=>{
  assert.match(unknownChoice('garment','shorts',garments),/Closest: .*sandShorts .*cutoff/)
  assert.match(unknownChoice('garment','shoes',garments),/boots .*highTops/)
  assert.match(unknownChoice('garment','jacket',garments),/motoJacket/)
  assert.doesNotMatch(unknownChoice('garment','shorts',garments),/Valid:/)
  assert.match(unknownChoice('garment','zzz',garments),/Valid: sandTop, /)
})
