import {test} from 'node:test'
import assert from 'node:assert/strict'
import {Quaternion,Vector3} from 'three'
import {createToeRelax} from '../../src/extremities/relax.js'
import {toes} from '../../src/extremities/controls.js'
import {normals} from '../../src/math/mesh.js'

import {fixture} from './toe-fixture.mjs'

const at=(a,i)=>new Vector3().fromArray(a,i*3)
const q=(m,i)=>new Quaternion().fromArray(m.rotations,i*4).normalize()
const near=(v,w)=>assert.ok(Math.abs(v-w)<1e-5,v+' vs '+w)

test('free toes release in sequence and can reverse or switch sides without accumulating motion',()=>{
  const {body,model}=fixture(),snapshot=structuredClone(model)
  const relax=createToeRelax(body,model)
  assert.equal(relax(model,'left',0),model)
  assert.equal(relax(model,'left',1,{curl:[0,0,0,0,0]}),model)
  const first={}
  relax(model,'left',.1,{},first)
  assert.ok(first.middletoeIp>0)
  assert.equal(first.bigtoeIp,undefined)
  const left=relax(model,'left',1)
  const copy=left.positions.slice()
  assert.deepEqual(left.positions.slice(75),model.positions.slice(75))
  const both=relax(left,'right',1)
  assert.deepEqual(left.positions,copy)
  assert.deepEqual(both.positions.slice(0,75),copy.slice(0,75))
  for(let i=0;i<25;i++)near(both.positions[3*i+1],both.positions[3*(25+i)+1])
  assert.deepEqual(both.normals,normals(both.positions,body.triangles))
  relax(model,'left',.3)
  assert.deepEqual(relax(model,'left',1).positions,copy)
  assert.deepEqual(model,snapshot)
})

test('the end hinge turns the entire nail bed without changing the native bends or a pinned neighbor',()=>{
  const {body,model}=fixture()
  const relax=createToeRelax(body,model)
  const curl=[0,25,0,0,0]
  const noTip=structuredClone(relax(model,'left',1,{curl,tip:0}))
  const record={}
  const full=relax(model,'left',1,{curl,tip:60},record)
  near(record.indextoeIp,25)
  near(record.indextoeDip,15)
  near(record.indextoeMtp,-4.5)
  assert.deepEqual(noTip.rotations,full.rotations)
  assert.deepEqual(noTip.joints,full.joints)
  assert.deepEqual(full.positions.slice(30),model.positions.slice(30))
  assert.ok(at(full.positions,8).y<at(noTip.positions,8).y-.001)
  near(at(full.positions,7).distanceTo(at(full.positions,8)),.004)
  near(at(full.joints,3).distanceTo(at(full.joints,4)),.02)
})

test('existing flexion consumes joint budgets and low clearance limits the actual bend',()=>{
  const {body,model}=fixture(),relax=createToeRelax(body,model)
  const profile={curl:[0,30,0,0,0],tip:70}
  const bent={...model,rotations:model.rotations.slice(),digits:{left:{indextoeDip:32}}}
  new Quaternion().setFromAxisAngle(new Vector3(0,0,1),-40*Math.PI/180).toArray(bent.rotations,16)
  const record={}
  const full=relax(bent,'left',1,profile,record)
  near(record.indextoeIp,3)
  near(record.indextoeDip,2)
  near(q(full,3).angleTo(q(full,4))*180/Math.PI,43)
  const lower=a=>a.map((x,i)=>i%3===1?x-.054:x)
  const low={...model,positions:lower(model.positions),joints:lower(model.joints)}
  const constrained={}
  const held=relax(low,'left',1,profile,constrained)
  assert.ok(constrained.indextoeIp>0&&constrained.indextoeIp<30)
  assert.ok(held.positions.every((x,i)=>i%3!==1||x>=0))
  near(at(held.positions,7).distanceTo(at(held.positions,8)),.004)
})

test('outer toes share a flexion budget when both inner and final angles are high',()=>{
  const {body,model}=fixture(),relax=createToeRelax(body,model)
  const record={}
  relax(model,'left',1,{curl:[0,0,0,42,37],tip:100},record)
  near(record.ringtoeIp+record.ringtoeDip,58)
  near(record.littletoeIp+record.littletoeDip,50)
})
