import test from 'node:test'
import assert from 'node:assert/strict'
import {head as rig,data,rest} from '../../scripts/precision/measure.mjs'
import {anatomy} from '../../src/head/anatomy.js'
import {faceDocument,parseFace} from '../../src/precision/document.js'
import {fitRF,groups} from '../../src/precision/balance/rf.js'
import {browStyle,browEnvelope} from '../../src/portrait/brows.js'
import {displaced,sliders} from '../../src/precision/solve/parameters.js'

const both=values=>({anatomy:{left:values,right:{...values}}})
const pose=h=>rig.apply(rest,h).head
const peak=(a,b)=>a.reduce((m,x,i)=>Math.max(m,Math.abs(x-b[i])*1000),0)

test('jaw motion moves the lower dental driver and skin in step',()=>{
  const base=rig.neutral({})
  for(const [id,held,moved] of [['maxillaAdvance',787,697],['mandibleAdvance',697,787],['boneBody',697,787]]){
    const {joints}=rig.neutral(both({[id]:75}))
    const point=(a,i)=>a.slice(3*i,3*i+3)
    assert.deepEqual(point(joints,held),point(base.joints,held))
    assert.notDeepEqual(point(joints,moved),point(base.joints,moved))
  }
  for(const id of ['pivotDepth','pivotHeight','openingGlide','sideGlide']){
    const h=both({[id]:100}),expression=id==='sideGlide'?{jawShift:1}:{jawOpen:1}
    assert.deepEqual(pose(h).teeth,pose({}).teeth)
    assert.ok(peak(pose({...h,expression}).teeth,pose({expression}).teeth)>.5)
    if(!id.endsWith('Glide'))continue
    const channels=h=>{const b=rig.binding(h);return b.channels(b.raw({expression}))}
    const a=channels({}),b=channels(h)
    for(let i=0;i<3;i++){
      const dx=j=>b[9*j+i]-a[9*j+i]
      assert.ok(Math.abs(dx(698)-dx(804))<1e-5)
    }
  }
})
test('soft tissue changes skin without moving teeth, joints or eyeballs',()=>{
  const base=rig.neutral({})
  for(const {id} of anatomy.Tissue){
    const q=rig.neutral(both({[id]:75}))
    assert.ok(peak(q.head,base.head)>2,id)
    for(const key of ['teeth','joints','eyeLeft','eyeRight'])assert.deepEqual(q[key],base[key])
  }
})
test('the same brow band drives grooming and RF with independent sides',()=>{
  const style=left=>browEnvelope(browStyle({},.2,{left}),[.08,.54,.93])
  const a=style({}),b=style({hairInnerWidth:80,hairMidWidth:-40,hairOuterWidth:50})
  assert.deepEqual(a.slice(0,18),b.slice(0,18))
  const width=(p,i)=>p[i+1]-p[i+4]
  assert.ok(width(b,18)>width(a,18)&&width(b,24)<width(a,24)&&width(b,30)>width(a,30))
  const head={preset:'neutral',...both({hairStart:-23,buccalPad:10}),expression:{browOuter:.5}}
  const result=fitRF({rig,data,head,enabled:new Set(['thickness'])})
  // Thickness alone has three degrees of freedom per side for seven spans.
  assert.ok(result.at(100).rms<result.initial&&result.at(100).rms<.75)
  const thin={...head,...both({hairInnerWidth:-70,hairMidWidth:-70,hairOuterWidth:-70})}
  const restore=fitRF({rig,data,head:thin,enabled:new Set(['thickness'])})
  assert.ok(restore.at(100).rms<restore.initial)
  assert.ok(restore.changes.every(c=>Math.abs(c.delta)<=25))
  assert.ok(result.changes.every(c=>/^hair.*Width$/.test(c.key)))
  assert.deepEqual(pose(result.at(100).head).anchor,pose(head).anchor)
  assert.ok(!sliders(head,true).some(c=>c.key.startsWith('hair')))
})
test('RF is a reversible slider-only fit, including visible brow shape',()=>{
  const head=faceDocument({preset:'neutral',expression:{smile:.3},...both({hairApex:12,openingGlide:40})}).head
  head.precision.points={3896:[0,0,0,22]}
  const copy=structuredClone(head)
  const fit=fitRF({rig,data,head,enabled:new Set(Object.keys(groups))})
  const a=fit.at(0),b=fit.at(50),c=fit.at(100)
  assert.deepEqual(head,copy)
  assert.deepEqual(a.head,head)
  assert.ok(c.rms<b.rms&&b.rms<a.rms)
  assert.ok(c.browRms<fit.browInitial)
  assert.ok(fit.changes.filter(c=>c.key.startsWith('hair')).every(c=>Math.abs(c.delta)<=25))
  assert.ok(fit.history.slice(1).every((x,i)=>x<fit.history[i]))
  assert.deepEqual(c.head.precision,head.precision)
  assert.deepEqual(c.head.expression,head.expression)
  const neutral=h=>pose({...h,expression:{}})
  assert.ok(!displaced(neutral(head).anchor,neutral(c.head).anchor,3896))
  assert.deepEqual(neutral(head).teeth,neutral(c.head).teeth)
  const saved=parseFace(JSON.parse(JSON.stringify(faceDocument(c.head))),rig)
  assert.deepEqual(saved.head,c.head)
  assert.deepEqual(pose(saved.head).anchor,pose(c.head).anchor)
})

test('brows track native actions at the ridge and preserve eyelid margins',()=>{
  const base=pose({})
  for(const [id,raw,w] of [['browInnerY','browRaiseInL',.29],['browPeakY','browDownL',-.38],['browOuterY','browRaiseOuterL',.29],['browSpan','browLateralL',-.42]]){
    const p=pose({anatomy:{left:{[id]:Math.sign(w)*100}}})
    const q=pose({rawExpression:{[raw]:Math.abs(w)}})
    const at=(h,i)=>h.anchor.slice(i*3,i*3+3)
    for(const i of [5117,5120,5118])assert.ok(peak(at(p,i),at(q,i))<.001,id)
    for(const i of [4050,3896,4009,7636,17148,12691,2977])assert.deepEqual(at(p,i),at(base,i))
    assert.deepEqual(p.teeth,base.teeth)
  }
})
