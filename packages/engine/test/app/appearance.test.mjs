import test from 'node:test'
import assert from 'node:assert/strict'
import {mapSize as N,packFaceMap} from '../../src/skin/face-map.ts'
import {normalizeProject} from '../../src/app/storage.ts'
import {project} from '../../src/app/models.ts'
import {complexionUniforms} from '../../src/portrait/complexion.ts'
import {skinMaterial} from '../../src/skin/material.ts'
import {lashSettings} from '../../src/portrait/head-properties.ts'
import {checkedMakeup} from '../../src/portrait/makeup.ts'
test('map validation is confined to the designated project field',()=>{
  const s=project('asian')
  const faceMap=packFaceMap(new Uint8Array(N*N*3))
  s.look.faceMap=faceMap
  assert.equal(normalizeProject(s).look.faceMap,faceMap)
  for(const bad of ['abc',faceMap.slice(0,-1)+'!',{data:faceMap},false]){
    assert.throws(()=>normalizeProject({...s,look:{...s.look,faceMap:bad}}))
  }
  assert.throws(()=>normalizeProject({...s,detail:{faceMap}}))
  assert.throws(()=>normalizeProject({...s,look:{other:faceMap}}))
})
test('the second pigment layer stays local and disabling the map neutralizes it',()=>{
  const a=complexionUniforms(),b=complexionUniforms(),skin=skinMaterial(a)
  const bytes=new Uint8Array(N*N*3)
  bytes.set([31,45,92])
  const look={skin:'#bc9472',skinMapDepth:98,skinMapRed:80,skinMapSheen:65}
  skin.update({...look,faceMap:packFaceMap(bytes)})
  assert.equal(a.uniforms.dermis.value.image.data[N*N*4+2],92)
  assert.equal(b.uniforms.dermis.value.image.data[N*N*4+2],0)
  skin.update(look)
  assert.equal(skin.uniforms.skinPhoto.value.x+skin.uniforms.skinPhoto.value.y+skin.uniforms.skinCoverage.value.w,0)
  a.dispose();b.dispose();skin.dispose()
})
test('older lash and liner settings have neutral length, width and edge defaults',()=>{
  const lashes=lashSettings({Melanin:.7})
  assert.equal(lashes.Melanin,.7)
  for(const id of ['UpperLength','LowerLength','FibreWidth','Fan','Curl']){
    assert.equal(lashes[id],.5)
    assert.throws(()=>lashSettings({[id]:1.1}))
  }
  const {Eyes}=checkedMakeup({Eyes:{Type:'ThinLiner'}})
  assert.equal(Eyes.Edge,.5)
  assert.equal(Eyes.SecondaryStrength,1)
})
