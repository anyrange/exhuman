import test from 'node:test'
import assert from 'node:assert/strict'
import {createGarment} from '../../src/clothing/wardrobe.ts'
import {previewBodyKey} from '../../src/motion/preview-store.ts'
import {motionOutfit} from '../../src/motion/preview-outfit.ts'

function example(){
  const skirt=createGarment('skirt')
  skirt.pattern.pleats={count:16,depth:23,press:50,stitch:30,hem:2}
  return {body:{engine:'epic',anchor:new Float32Array(9)},model:{head:{},positions:new Float32Array(9)},
    items:[skirt,createGarment('sweater'),createGarment('ribbon')],state:{dynamics:{legs:40}},
    template:'standard',bodyVersion:'build'}
}

test('standing garment identity excludes live materials and selection',async()=>{
  const input=example(),key=await previewBodyKey(input,[])
  const next=structuredClone(input)
  next.items[1].name='Winter'
  next.items[1].region='cuffs'
  next.items[1].regions.cuffs.material.color='#112233'
  next.items[2].regions.tails.material.roughness=.23
  assert.equal(await previewBodyKey(next,[]),key)
  for(const template of ['Take','Sitting'])
    assert.notDeepEqual(motionOutfit(next.items,template),motionOutfit(input.items,template))
  next.items[2].regions.tails.material.opacity=.14
  assert.notEqual(await previewBodyKey(next,[]),key,'ribbon opacity bakes occlusion')
  const veil=createGarment('sunveil'),other=structuredClone(veil)
  other.regions.veil.material.color='#123456'
  assert.notDeepEqual(motionOutfit([veil]),motionOutfit([other]))
})

test('a settled drape belongs to the standing loop',async()=>{
  const input=example(),key=await previewBodyKey(input,[])
  input.items[1].drape={key:'settled',rotations:[0,0,0,1],offsets:'folds'}
  const settled=await previewBodyKey(input,[])
  assert.notEqual(settled,key)
  input.items[1].drape.offsets='changed'
  assert.notEqual(await previewBodyKey(input,[]),settled)
})
