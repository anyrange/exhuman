import test from 'node:test'
import assert from 'node:assert/strict'
import {hasClothing} from '../../src/clothing/visibility.js'

test('Only an equipped import with an attached mesh enables clothing',()=>{
  for(const slot of ['outer','bottom','head']){
    const attachments={[slot]:{name:'swatch.glb'}}
    const look={[slot]:'custom',clothing:false}
    assert.equal(hasClothing({look:{[slot]:'none'},attachments}),false)
    assert.equal(hasClothing({look}),false)
    assert.equal(hasClothing({look,attachments}),true)
  }
})

test('The master switch can restore worn layers but cannot reveal hidden alternatives',()=>{
  const look={clothing:false,style:'sport'}
  const wardrobe={items:[{visible:false}]}
  assert.equal(hasClothing({look,wardrobe}),false)
  wardrobe.items.push({visible:true})
  assert.equal(hasClothing({look,wardrobe}),true)
  assert.equal(hasClothing({look:{clothing:true,style:'sport'}}),false)
})
