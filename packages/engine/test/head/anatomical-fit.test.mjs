import test from 'node:test'
import assert from 'node:assert/strict'
import {head as rig,rest} from '../support/measure.mjs'
import {anatomy} from '../../src/head/anatomy.ts'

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
