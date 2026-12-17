import test from 'node:test'
import assert from 'node:assert/strict'
import {complexionUniforms} from '../src/portrait/complexion.js'
import {bodyPatchMap} from '../src/skin/body-variation.js'
import {mapSize,packFaceMap} from '../src/skin/face-map.js'
import {skinMaterial} from '../src/skin/material.js'
import {readSkinFile,skinValues} from '../src/skin/file.js'
import {applyFinish} from '../src/skin/parameters.js'

test('the three pigment channels are independent and wrap without bleeding into adjacent slices',()=>{
  const data=bodyPatchMap(),pitch=mapSize/8,n=pitch-2
  assert.equal(data.length,mapSize*mapSize*4)
  assert.equal(data,bodyPatchMap())
  const pixel=(i,j,z)=>4*((Math.floor(z/8)*pitch+j)*mapSize+(z%8)*pitch+i)
  function same(a,b){
    for(let c=0;c<3;c++)assert.equal(data[a+c],data[b+c])
  }
  let difference=0
  for(let z=0;z<n;z++)for(let i=1;i<=n;i++){
    same(pixel(0,i,z),pixel(n,i,z))
    same(pixel(n+1,i,z),pixel(1,i,z))
    same(pixel(i,0,z),pixel(i,n,z))
    same(pixel(i,n+1,z),pixel(i,1,z))
    const k=pixel(i,i,z)
    if(data[k]!==data[k+1]&&data[k+1]!==data[k+2])difference++
  }
  assert.ok(difference>n*n*.9)
})

test('patches are opt-in and stay independent of the pores, face map and skin finish',()=>{
  const a=complexionUniforms(),b=skinMaterial(a),map=a.uniforms.dermis.value
  const {data,depth}=map.image,len=mapSize*mapSize*4
  const base=data.slice(0,len),look={skin:'#be9278'}
  const values=()=>b.uniforms.skinPatches.value.toArray()
  try{
    b.update(look)
    assert.deepEqual(values(),[0,0,125,0])
    assert.equal(depth,3)
    assert.ok(data.subarray(2*len).every(v=>v===0))
    Object.assign(look,{skinPatchTone:52,skinPatchFlush:25,skinPatchSize:4,skinPatchSeed:17})
    applyFinish(look,'Oily')
    b.update(look)
    assert.deepEqual(values(),[.52,.25,250,17])
    const initial=map.version
    b.update({...look,skinPatchSeed:71})
    assert.equal(map.version,initial)
    assert.equal(values()[3],71)
    b.update({...look,faceMap:packFaceMap(new Uint8Array(3*mapSize*mapSize).fill(91))})
    assert.equal(data[len],91)
    assert.deepEqual(data.subarray(0,len),base)
    assert.deepEqual(data.subarray(2*len),bodyPatchMap())
    b.update({skin:look.skin})
    assert.deepEqual(values(),[0,0,125,0])
  }finally{b.dispose();a.dispose()}
})

test('old skin files remain neutral and current ones retain the pattern',()=>{
  const format='humanoit-skin-1'
  const skin=skinValues({skin:'#906647',skinPatchTone:42,skinPatchFlush:23,skinPatchSize:9,skinPatchSeed:56})
  assert.deepEqual(readSkinFile({format,skin}),skin)
  assert.throws(()=>readSkinFile({format,skin:{...skin,skinPatchFlush:null}}))
  for(const k of Object.keys(skin))if(k.startsWith('skinPatch'))delete skin[k]
  const restored=readSkinFile({format,skin})
  assert.equal(restored.skinPatchTone,0)
  assert.equal(restored.skinPatchFlush,0)
  assert.equal(restored.skinPatchSize,8)
})
