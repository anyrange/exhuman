import test from 'node:test'
import assert from 'node:assert/strict'
import {createLayers,layerSlots} from '../src/skin/texture-layers.ts'
import {textureSlots,legacyTextureSlots,createOverrides} from '../src/studio/overrides.ts'

test('Retired expression attachments cannot request a skin library or enable other channels',async()=>{
 const dummy=createOverrides()
 assert.equal(new Set([...textureSlots,...legacyTextureSlots]).size,24)
 const attachments=Object.fromEntries(legacyTextureSlots.map(id=>[id,{id}]))
 await dummy.restore(attachments,()=>assert.fail('Unexpected texture request'))
 dummy.update({shade:'studio',textureOverrides:true})
 assert.equal(dummy.enabled,false)
 assert.deepEqual(dummy.uniforms.customFace.value.toArray(),[0,0,0,0])
 dummy.dispose()
})

test('Chest and garment channels use their own texture layers',()=>{
 const d=createLayers()
 const indices=Object.fromEntries(layerSlots.map((key,i)=>[key,i]))
 let releases=0
 d.use({indices,map:{dispose(){releases++}}})
 d.update(.75)
 assert.equal(d.uniforms.customBlend.value,.75)
 assert.deepEqual(d.uniforms.customChest.value.toArray(),[0,1,2])
 assert.deepEqual(d.uniforms.customKnit.value.toArray(),[3,4,5])
 assert.deepEqual(d.uniforms.customCollar.value.toArray(),[6,7])
 d.use()
 assert.equal(releases,1)
})
