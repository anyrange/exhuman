import test from 'node:test'
import assert from 'node:assert/strict'
import {Vector4} from 'three'
import {underLayer} from '../../src/clothing/definitions.js'
import {createGarment} from '../../src/clothing/wardrobe.js'
import {fitHeadwear} from '../../src/hair-studio/headwear.js'
import {settings,stride} from '../../src/hair-studio/curves.js'
import {strands} from '../../src/hair-studio/render.js'

test('the visible cuff fits over strands transiently and respects fit changes',()=>{
  const groom=settings('waves'),src=new Float32Array(stride)
  const look=Object.freeze({hair:'studio',groom,hairColor:'#ac9476'})
  const initial=structuredClone(groom)
  const item=createGarment('beanie')
  const view=strands({src},{out:src},groom)
  const cover=view.mesh.material.uniforms.hairCover.value
  const visible=underLayer(look,[item])
  view.update(visible)
  assert.equal(visible.groom,groom)
  assert.ok(cover.w>0&&cover.x>0&&cover.y<0)
  const original=cover.clone()
  const fit=item.regions.whole.fit
  fit.height+=10
  view.update(underLayer(look,[item]),true)
  assert.ok(cover.z>original.z)
  fit.tilt+=5
  fit.ease+=2
  view.update(underLayer(look,[item]))
  assert.ok(cover.x<original.x&&cover.w>original.w)
  item.visible=false
  assert.equal(underLayer(look,[item]),look)
  view.update(underLayer(visible,[item]))
  assert.deepEqual(cover.toArray(),[0,0,0,0])
  assert.deepEqual(groom,initial)
  view.dispose()
})

test('removal and clothing visibility disable compression on preview frames',()=>{
  const item=createGarment('beanie')
  const fitted=underLayer({clothing:true},[item])
  const target=fitHeadwear(new Vector4(),fitted.hairCover)
  assert.ok(target.w>0)
  for(const look of [underLayer(fitted,[]),underLayer({...fitted,clothing:false},[item])]){
    assert.equal(look.hairCover,undefined)
    fitHeadwear(target,look.hairCover)
    assert.deepEqual(target.toArray(),[0,0,0,0])
  }
})
