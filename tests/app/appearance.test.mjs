import test from 'node:test'
import assert from 'node:assert/strict'
import {mapSize as N,unpackFaceMap,packFaceMap} from '../../src/skin/face-map.js'
import {transfer,confidence,location} from '../../src/app/appearance/transfer.js'
import {normalizeProject} from '../../src/app/storage.js'
import {project} from '../../src/app/models.js'
import {complexionUniforms} from '../../src/portrait/complexion.js'
import {skinMaterial} from '../../src/skin/material.js'
import {lashSettings} from '../../src/portrait/head-properties.js'
import {checkedMakeup} from '../../src/portrait/makeup.js'

test('local contrast preserves pigment location and rejects a broad light gradient',()=>{
  const atlas=Array.from({length:N*N},(_,i)=>{
    const [x]=location(i)
    return [180,130,110].map(c=>c*(1+x/360))
  })
  const spot=175*N+265,glint=175*N+125
  atlas[spot]=[156,93,81]
  atlas[glint]=[230,205,185]
  const bytes=unpackFaceMap(transfer(atlas,[180,130,110]).faceMap)
  assert(bytes[3*spot]>120)
  assert(bytes[3*(spot-10)]<3)
  assert.equal(bytes[3*glint],0)
  assert(bytes[3*glint+2]>80)
  assert.equal(packFaceMap(bytes).length,N*N*4)
})
test('eye, mouth, hair, nostril and outside-head samples cannot paint the cheeks',()=>{
  const skin=[178,128,110]
  for(const [x,y] of [[0,-63],[8,-35],[32,10],[0,70],[89,3]])
    assert.equal(confidence(x,y,skin,skin),0)
  assert.equal(confidence(35,-18,[15,15,15],skin),0)
  assert.equal(confidence(-35,-18,skin,skin),1)
})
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
