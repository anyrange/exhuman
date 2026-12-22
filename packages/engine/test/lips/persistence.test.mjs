import assert from 'node:assert/strict'
import test from 'node:test'
import {packLipMap,unpackLipMap} from '../../src/lips/map.ts'
import {project} from '../../src/app/models.ts'
import {bundle,readProject,checkedFace} from '../../src/app/storage.ts'
import {restoreTab} from '../../src/app/reset.ts'
import {captureFace,useFace} from '../../src/app/face-recipe.ts'
import {packFaceMap,mapSize} from '../../src/skin/face-map.ts'
import {newSlotSet} from '../../src/studio/material-slots.ts'
import {materialView} from '../../src/studio/figure.ts'

const data=Uint8Array.from({length:512*256*4},(_,i)=>i%256)
const lipMap=packLipMap(data,'generated')
const faceMap=packFaceMap(new Uint8Array(mapSize*mapSize*3).fill(127))
const fields={lipMap,lipLowerMix:24,lipMapStrength:0,lipLowerColor:'#a42159',lipGloss:96,lipFine:0,lowerLipShade:52}
const check=look=>{
  for(const [k,v] of Object.entries(fields))assert.ok(look[k]===v,k)
}

test('lip material keeps exact RGBA samples and provenance across both sources',()=>{
  for(const source of ['photo','generated']){
    const copy=unpackLipMap(packLipMap(data,source))
    assert.equal(copy.source,source)
    assert.deepEqual(copy.bytes,data)
  }
  assert.throws(()=>packLipMap(data,'other'))
  assert.throws(()=>packLipMap(data.subarray(1),'photo'))
  assert.throws(()=>packLipMap(Array.from(data),'photo'))
})

test('project, face library and Face reset preserve independent lip and skin material',async()=>{
  const s=project('neutral'),base=structuredClone(s)
  Object.assign(s.look,fields,{faceMap})
  s.faceLibrary=[checkedFace({...captureFace(s),name:'First',id:crypto.randomUUID(),thumb:'data:image/jpeg;base64,QQ=='})]
  const copy=await readProject(await bundle(s))
  assert.ok(copy.look.faceMap===faceMap)
  check(copy.look)
  check(copy.faceLibrary[0].look)
  const saved=structuredClone(copy)
  useFace(copy,captureFace(base))
  assert.equal(copy.look.lipMap,undefined)
  useFace(copy,copy.faceLibrary[0])
  check(copy.look)
  restoreTab(copy,base,'Face')
  assert.equal(copy.look.lipMap,undefined)
  assert.equal(copy.look.lipLowerMix,0)
  assert.ok(copy.look.faceMap===faceMap)
  restoreTab(copy,saved,'Face')
  check(copy.look)
  copy.look.creatorMaterials={...newSlotSet(),enabled:true,inherit:false}
  assert.equal(materialView(copy.look).lipMap,null)
  check(copy.look)
})

test('large project budget adds room only for a valid lip chart',async()=>{
  const s=project('neutral')
  s.look.lipMap=lipMap
  s.look.faceMap=faceMap
  s.detail.rows=Array(800).fill('x'.repeat(1024))
  const json=new TextEncoder().encode(JSON.stringify(s))
  assert.ok(json.length>2e6)
  checkSize(await readProject(json))
  checkSize(await readProject(await bundle(s)))
  function checkSize(copy){
    assert.equal(copy.detail.rows.length,800)
    assert.ok(copy.look.lipMap===lipMap)
  }
  delete s.look.lipMap
  s.detail.rows=Array(1450).fill('x'.repeat(1024))
  await assert.rejects(bundle(s),/budget/)
  await assert.rejects(readProject(new TextEncoder().encode(JSON.stringify(s))),/budget/)
})
