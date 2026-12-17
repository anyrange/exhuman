import assert from 'node:assert/strict'
import test from 'node:test'
import {packLipMap,unpackLipMap} from '../../src/lips/map.js'
import {project} from '../../src/app/models.js'
import {bundle,readProject,normalizeProject,checkedFace} from '../../src/app/storage.js'
import {restoreTab} from '../../src/app/reset.js'
import {captureFace,useFace} from '../../src/app/face-recipe.js'
import {packFaceMap,mapSize} from '../../src/skin/face-map.js'
import {skinValues,readSkinFile} from '../../src/skin/file.js'
import {applyFace,faceDocument,parseFace} from '../../src/precision/document.js'
import {newSlotSet} from '../../src/studio/material-slots.js'
import {materialView} from '../../src/studio/figure.js'

const data=Uint8Array.from({length:512*256*4},(_,i)=>i%256)
const lipMap=packLipMap(data,'generated')
const faceMap=packFaceMap(new Uint8Array(mapSize*mapSize*3).fill(127))
const fields={lipMap,lipLowerMix:24,lipMapStrength:0,lipLowerColor:'#a42159',lipGloss:96,lipFine:0,lowerLipShade:52}
const check=look=>{
  for(const [k,v] of Object.entries(fields))assert.ok(look[k]===v,k)
}
const rig={hasIdentity:id=>id==='neutral',neutral:()=>{}}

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

test('only the validated lip chart bypasses the normal project string limit',()=>{
  const s=project('neutral')
  for(const bad of [false,{},lipMap.slice(0,-1),lipMap+'A',lipMap.replace('generated','untrusted'),
    lipMap.slice(0,-2)+'B=',lipMap.slice(0,-3)+'!A=',faceMap]){
    assert.throws(()=>normalizeProject({...s,look:{lipMap:bad}}),/lip map/)
    assert.throws(()=>parseFace(faceDocument(s.head,{lipMap:bad}),rig),/lip map/)
  }
  for(const look of [{lipMapStrength:101},{lipLowerMix:-1},{lipLowerColor:'pink'},{lipLowerMix:'1'}]){
    assert.throws(()=>normalizeProject({...s,look}),/lip/)
    assert.throws(()=>parseFace(faceDocument(s.head,look),rig),/lip/)
  }
  for(const patch of [{detail:{lipMap}},{look:{extra:lipMap}},{look:{lower:{lipMap}}}]){
    assert.throws(()=>normalizeProject({...s,...patch}),/Unexpected data/)
  }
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

test('precision face round trip and legacy face replacement clear stale lip maps',()=>{
  const s=project('neutral')
  const file=faceDocument(s.head,fields)
  assert.ok(JSON.stringify(file,null,2).length<1.2e6)
  applyFace(s,parseFace(JSON.parse(JSON.stringify(file)),rig))
  check(s.look)
  applyFace(s,parseFace({version:1,head:{preset:'neutral'},name:'Old',look:{}},rig))
  assert.equal(s.look.lipMap,undefined)
  assert.equal(s.look.lipMapStrength,100)
  assert.equal(s.look.lipLowerMix,0)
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

test('portable skin retains mapped lip finish, excludes unrelated fields and still accepts legacy files',()=>{
  const s=project('neutral'),format='forma-skin-1'
  const legacy=readSkinFile({format,skin:skinValues(s.look)})
  assert.ok(!Object.hasOwn(legacy,'lipMap'))
  Object.assign(s.look,fields,{faceMap,originalPhoto:'private'})
  const json=JSON.stringify({format,skin:skinValues(s.look)},null,2)
  assert.ok(json.length<1.4e6&&!json.includes('originalPhoto'))
  const file=JSON.parse(json),look=readSkinFile(file)
  check(look)
  assert.ok(look.faceMap===faceMap)
  for(const patch of [{lipMap:'bad'},{lipFine:-10},{lipColor:'x'},{lipLowerMix:200}]){
    assert.throws(()=>readSkinFile({format,skin:{...file.skin,...patch}}),/lip/)
  }
})
