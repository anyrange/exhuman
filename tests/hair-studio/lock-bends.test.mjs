import test from 'node:test'
import assert from 'node:assert/strict'
import {BoxGeometry} from 'three'
import {N,stride} from '../../src/hair-studio/curves.js'
import {createLockField} from '../../src/hair-studio/locks/field.js'
import {sectionLayout} from '../../src/hair-studio/locks/render-sections.js'
import {guardTip,projectBend,sectionRisks} from '../../src/hair-studio/locks/contact-bends.js'

test('a short span over a fold can bend without lifting the original knots',()=>{
  const g=new BoxGeometry(.004,.08,.124).translate(0,1.32,0)
  const support=createLockField()([{positions:g.attributes.position.array,index:g.index.array}]).support()
  const a=Float32Array.of(-.012,1.32,.061),b=Float32Array.of(.012,1.32,.061)
  const from=a.slice(),to=b.slice(),out=new Float32Array(3)
  assert.ok(projectBend(out,a,b,support)>0)
  assert.ok(out[2]>.062)
  assert.deepEqual(a,from);assert.deepEqual(b,to)
  assert.equal(projectBend(out,a,b,createLockField()([]).support()),0)
  assert.deepEqual(out,b)
})

test('a terminal jump over the shoulder is bounded, while a genuine long tip stays attached',()=>{
  const support=createLockField()([]).support(),prev=Float32Array.of(.04,1.36,.065)
  const tip=Float32Array.of(.04,1.36,-.063),original=tip.slice()
  assert.equal(guardTip(tip,prev,.038,support),false)
  assert.deepEqual(tip,original)
  assert.equal(guardTip(tip,prev,.016,support),true)
  assert.ok(Math.abs(tip[2]-.049)<1e-6)
  assert.equal(guardTip(tip,prev,.016,support),false)
})

test('distant nearly straight fibers can collapse, while a curl and nearby collar keep their shape',()=>{
  const ids=Uint16Array.of(0,1,2,3),out=new Float32Array(4*stride)
  for(let i=0;i<4;i++)for(let j=0;j<N;j++){
    out.set([i===1&&j%2?.008:0,(i<2?1.73:1.46)-j*(i<2?.005:.014),i===3?-.05:.07],i*stride+j*3)
  }
  const contact={gap:()=>.003}
  const layout=sectionLayout({out,ids},contact)
  assert.ok(layout.error.slice(0,6).every(n=>n<=3))
  assert.ok(layout.error.slice(6,12).every(n=>n>18))
  assert.ok(layout.body.slice(12).every(Boolean))
  assert.ok(layout.risks.slice(12,18).every(Boolean))
  assert.ok(layout.risks.slice(18).every(n=>n===0))
  assert.ok(sectionRisks(out,{gap:()=>.1}).every(n=>n===0))
  assert.equal(layout.capacity,60)
})
