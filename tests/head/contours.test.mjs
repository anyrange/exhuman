import assert from 'node:assert/strict'
import test from 'node:test'
import {browEnvelope,browStyle} from '../../src/portrait/brows.js'
import {createAnatomy} from '../../src/head/anatomy.js'
import {HEAD,JOINTS} from '../../src/head/archive.js'

test('neck taper narrows the upper side and widens the base without moving the opposite side or jaw',()=>{
  const anchor=new Float32Array(HEAD*3),mask=new Float32Array(HEAD)
  anchor.set([.052,1.52,.016, .051,1.48,.01, -.052,1.52,.016, .05,1.52,.059, .04,1.42,.016])
  mask.fill(1,0,5)
  const sculpt=createAnatomy({mask,fit:[1,0,0,0,0,1,0,0,0,0,1,0]},anchor)
  const rest=new Float32Array(3*(HEAD+JOINTS))
  assert.deepEqual(sculpt(rest,{}),rest)
  const out=sculpt(rest,{left:{neckTaper:80}}).subarray(3*JOINTS)
  assert.ok(out[0]<0&&out[3]>0)
  assert.ok(out.slice(4).every(v=>v===0))
  assert.equal(out[1],0)
  assert.equal(out[2],0)
})

test('inner slope moves the brow head independently of arch, tail, thickness and opposite side',()=>{
  const stations=[0,.15,.22,.55,.95]
  const sample=hairDip=>browEnvelope(browStyle({},0,{left:{hairDip}}),stations)
  const before=sample(0),after=sample(60),half=before.length/2
  assert.deepEqual(after.slice(0,half),before.slice(0,half))
  assert.deepEqual(after.slice(half+12),before.slice(half+12))
  assert.ok(after[half+1]<before[half+1])
  assert.ok(Math.abs(after[half+1]-after[half+4]-before[half+1]+before[half+4])<1e-6)
})

test('cheek curvature counterbalances the ridge and flank while protecting the mouth',()=>{
  const anchor=new Float32Array(HEAD*3),mask=new Float32Array(HEAD)
  anchor.set([.035,1.521,.103, .046,1.521,.097, .018,1.536,.119, -.035,1.521,.103])
  mask.fill(1,0,4)
  const sculpt=createAnatomy({mask,fit:[1,0,0,0,0,1,0,0,0,0,1,0]},anchor)
  const base=new Float32Array(3*(HEAD+JOINTS))
  const out=sculpt(base,{left:{cheekCurve:100}}).subarray(3*JOINTS)
  assert.ok(out[2]<0&&out[5]>0)
  assert.ok(out.slice(6).every(v=>v===0))
  assert.ok(base.every(v=>v===0))
})
