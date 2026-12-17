import test from 'node:test'
import assert from 'node:assert/strict'
import {Scene} from 'three'
import {project} from '../../src/app/models.js'
import {bundle,readProject,checkedFace} from '../../src/app/storage.js'
import {captureFace,useFace} from '../../src/app/face-recipe.js'
import {keyDiameterLimit} from '../../src/studio/close-light.js'
import {portraitLighting} from '../../src/precision/viewport.js'
import {makeLight,moods} from '../../src/studio/rig-light.js'

const settings={
  keyColor:'#fFaA22',fillColor:'#663344',ambientColor:'#ab01F2',backdrop:'#030204',
  keyTarget:[.1,1.2,-.4],fillTarget:[-.2,.72,.04]
}

test('a saved project retains valid close-up colors and positions without adding them to older looks',async()=>{
  const state=project('neutral')
  const legacy=await readProject(await bundle(state))
  for(const key of Object.keys(settings))assert.ok(!Object.hasOwn(legacy.look,key))
  Object.assign(state.look,settings)
  const opened=await readProject(await bundle(state))
  for(const [key,value] of Object.entries(settings))assert.deepEqual(opened.look[key],value)
})

test('invalid picker colors and aim points fall back safely in projects and saved faces',async()=>{
  const state=project('neutral')
  Object.assign(state.look,{
    keyColor:123,fillColor:[],ambientColor:{},backdrop:'invalid',
    keyTarget:[0,1],fillTarget:[1,null,3],keySpot:true,fillSpot:true
  })
  const opened=await readProject(await bundle(state))
  const face=checkedFace({...captureFace(state),name:'Test',id:crypto.randomUUID(),thumb:'data:image/jpeg;base64,QQ=='})
  for(const key of Object.keys(settings)){
    assert.ok(!Object.hasOwn(opened.look,key))
    assert.ok(!Object.hasOwn(face.lighting,key))
  }
  assert.equal(opened.look.keySpot,true)
  assert.equal(face.lighting.fillSpot,true)
  assert.equal(state.look.keyColor,123)
})

test('key diameter travels with optional lighting and stays absent from older looks',async()=>{
  const state=project('neutral')
  const old=captureFace(state)
  assert.ok(!Object.hasOwn((await readProject(await bundle(state))).look,'keyDiameter'))
  Object.assign(state.look,{keySpot:true,keyDiameter:26})
  const opened=await readProject(await bundle(state))
  assert.equal(opened.look.keyDiameter,26)
  const face=captureFace(opened)
  assert.equal(face.lighting.keyDiameter,26)
  assert.ok(!Object.hasOwn(face.look,'keyDiameter'))
  useFace(state,old,false)
  assert.equal(state.look.keyDiameter,26)
  useFace(state,old,true)
  assert.ok(!Object.hasOwn(state.look,'keyDiameter'))
  useFace(state,face,true)
  assert.equal(state.look.keyDiameter,26)
  for(const [value,expected] of [['large',undefined],[-5,0],[1e6,keyDiameterLimit]]){
    state.look.keyDiameter=value
    assert.equal((await readProject(await bundle(state))).look.keyDiameter,expected)
  }
})

test('strip reflections travel as optional studio lighting with fractional direction',async()=>{
  const state=project('neutral'),legacy=captureFace(state)
  assert.ok(!Object.hasOwn(legacy.lighting,'polishStrip'))
  const lamps={polishStrip:true,polishAngle:37.5,polishElevation:-16.5,polishPower:80,polishSize:65}
  Object.assign(state.look,lamps)
  const opened=await readProject(await bundle(state))
  const face=captureFace(opened)
  for(const [id,value] of Object.entries(lamps)){
    assert.equal(face.lighting[id],value)
    assert.ok(!Object.hasOwn(face.look,id))
  }
  useFace(opened,legacy,false)
  assert.equal(opened.look.polishStrip,true)
  useFace(opened,legacy,true)
  assert.ok(!Object.hasOwn(opened.look,'polishStrip'))
  useFace(opened,face,true)
  assert.equal(opened.look.polishStrip,true)
  opened.look.polishStrip='yes'
  assert.ok(!Object.hasOwn((await readProject(await bundle(opened))).look,'polishStrip'))
})

test('Face Studio keeps its own shadow intensity across mood changes',()=>{
  const rig=makeLight(new Scene())
  for(const light of Object.keys(moods)){
    portraitLighting(rig,{light,keyShadow:90})
    assert.equal(rig.key.shadow.intensity,.14)
    if(light==='daylight')assert.equal(rig.key.intensity,2.04)
  }
  rig.setMood()
  assert.equal(rig.key.shadow.intensity,.76)
  rig.dispose()
})
