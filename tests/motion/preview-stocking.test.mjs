import test from 'node:test'
import assert from 'node:assert/strict'
import {createGarment} from '../../src/clothing/wardrobe.js'
import {motionOutfit} from '../../src/motion/preview-outfit.js'
import {previewBodyKey} from '../../src/motion/preview-store.js'

const mark={id:1,kind:'run',side:'l',region:'leg',point:[.1,.4,0],normal:[0,0,1],
  tangent:[0,1,0],width:.01,length:.04,progress:.25,seed:42}

for(const template of ['standard','Sitting','Take'])test(template+' separates pull settings and stocking appearance from baked inputs',async()=>{
  const items=[createGarment('stocking'),createGarment('ribbon')]
  const input={body:{engine:'epic',anchor:new Float32Array(9)},model:{head:{},positions:new Float32Array(9)},
    state:{},template}
  const keys=async items=>[motionOutfit(items,template),await previewBodyKey({...input,items},[])]
  const base=await keys(items)
  const next=structuredClone(items),[stocking,ribbon]=next
  stocking.region='leg'
  stocking.name='Custom knit'
  stocking.damageProfile='staged'
  const leg=stocking.regions.leg
  Object.assign(leg.damage,{hold:.32,enabled:false,rate:9,threshold:230})
  Object.assign(leg.material,{knitVersion:2,color:'#112233',opacity:.6,roughness:.42})
  const before=structuredClone(next)
  assert.deepEqual(await keys(next),base)
  assert.deepEqual(next,before)
  const changes=async previous=>{
    const result=await keys(next)
    assert.notDeepEqual(result[0],previous[0])
    assert.notEqual(result[1],previous[1])
  }
  stocking.damageBake={version:1,chart:1,generator:1,marks:[mark]}
  await changes(base)
  const partial=await keys(next)
  stocking.damageBake={...stocking.damageBake,marks:[{...mark,kind:'opening',progress:1}]}
  await changes(partial)
  delete stocking.damageBake
  assert.deepEqual(await keys(next),base)
  leg.damage.unknown=true
  await changes(base)
  delete leg.damage.unknown
  stocking.regions.band.contact={...stocking.regions.band.contact,ratio:87}
  await changes(base)
  stocking.regions.band.contact=items[0].regions.band.contact
  ribbon.regions.tails.material={...ribbon.regions.tails.material,opacity:.25}
  await changes(base)
})
