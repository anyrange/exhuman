import test from 'node:test'
import assert from 'node:assert/strict'
import {Color,MathUtils,Scene,Vector3} from 'three'
import {defaultRimElevation,makeLight,moods} from '../../src/studio/rig-light.js'
import {project} from '../../src/app/models.js'
import {captureFace,useFace} from '../../src/app/face-recipe.js'
import {bundle,readProject} from '../../src/app/storage.js'

const authored={rimIndependent:true,rimAngle:-73,rimElevation:-35,rimPower:38,rimColor:'#d68455'}
const direction=l=>l.position.clone().sub(l.target.position).normalize()
const snapshot=l=>[...l.position.toArray(),...l.color.toArray(),l.intensity]

test('detaching the existing rim preserves the initial light and leaves other lamps on the rig',()=>{
  const scene=new Scene(),rig=makeLight(scene)
  const defaults={lightAngle:28,edgePower:59,exposure:-.5,keySpot:true,fillSpot:true}
  rig.setMood('daylight',defaults)
  const lamps=scene.children.slice(),edge=rig.edge,old=snapshot(edge)
  const companions=[rig.activeKey,rig.activeFill,rig.back,rig.hemi]
  const others=companions.map(snapshot)
  rig.setMood('daylight',{...defaults,rimIndependent:true,rimAngle:28,rimPower:59})
  assert.ok(snapshot(edge).every((n,i)=>Math.abs(n-old[i])<1e-12))
  rig.setMood('daylight',{...defaults,...authored})
  assert.equal(rig.edge,edge)
  assert.deepEqual(scene.children,lamps)
  assert.deepEqual(companions.map(snapshot),others)
  assert.equal(edge.castShadow,false)
  assert.deepEqual(edge.color,new Color(authored.rimColor))
  assert.ok(Math.abs(edge.intensity-moods.daylight.edge[1]*.38*2**-.5)<1e-12)
  const az=Math.atan2(2.2,-3.3)+MathUtils.degToRad(authored.rimAngle)
  const el=MathUtils.degToRad(authored.rimElevation)
  const expected=new Vector3(Math.sin(az)*Math.cos(el),Math.sin(el),Math.cos(az)*Math.cos(el))
  assert.ok(direction(edge).distanceTo(expected)<1e-12)
  const manual=snapshot(edge)
  rig.setMood('daylight',{...defaults,...authored,lightAngle:-130,edgePower:0})
  assert.deepEqual(snapshot(edge),manual)
  assert.equal(rig.back.intensity,0)
  rig.setMood('daylight',{...defaults,...authored,rimIndependent:false})
  assert.deepEqual(snapshot(edge),old)
  rig.dispose()
})

test('rim range limits and invalid values are safe before and after loading a project',async()=>{
  const rig=makeLight(new Scene()),state=project('neutral')
  for(const sign of [-1,1]){
    const outOfRange={rimIndependent:true,rimPower:400*sign,rimAngle:300*sign,rimElevation:125*sign}
    rig.setMood('sand',outOfRange)
    const expected={rimIndependent:true,rimPower:sign>0?200:0,rimAngle:sign*180,rimElevation:sign*80}
    const bounded=snapshot(rig.edge)
    rig.setMood('sand',expected)
    assert.deepEqual(snapshot(rig.edge),bounded)
    Object.assign(state.look,outOfRange)
    const opened=await readProject(await bundle(state))
    for(const [k,v] of Object.entries(expected))assert.equal(opened.look[k],v)
  }
  const invalid={rimIndependent:true,rimColor:'invalid',rimPower:NaN,rimAngle:Infinity,rimElevation:null}
  rig.setMood('graphite',invalid)
  assert.deepEqual(rig.edge.color,new Color(moods.graphite.edge[0]))
  assert.equal(rig.edge.intensity,moods.graphite.edge[1])
  assert.ok(Math.abs(direction(rig.edge).y-Math.sin(MathUtils.degToRad(defaultRimElevation)))<1e-12)
  Object.assign(state.look,invalid)
  const opened=await readProject(await bundle(state))
  for(const k of ['rimAngle','rimColor','rimPower','rimElevation'])assert.ok(!Object.hasOwn(opened.look,k))
  rig.dispose()
})

test('only lighting-enabled face imports replace the authored rim, and old projects stay linked',async()=>{
  const state=project('neutral')
  const original=captureFace(state)
  const legacy=await readProject(await bundle(state))
  for(const k of Object.keys(authored))assert.ok(!Object.hasOwn(legacy.look,k))
  Object.assign(state.look,authored)
  const opened=await readProject(await bundle(state))
  const face=captureFace(opened)
  for(const [key,value] of Object.entries(authored)){
    assert.equal(opened.look[key],value)
    assert.equal(face.lighting[key],value)
    assert.ok(!Object.hasOwn(face.look,key))
  }
  useFace(state,original,false)
  assert.equal(state.look.rimIndependent,true)
  useFace(state,original,true)
  for(const k of Object.keys(authored))assert.ok(!Object.hasOwn(state.look,k))
  useFace(state,face,true)
  for(const [key,value] of Object.entries(authored))assert.equal(state.look[key],value)
})
