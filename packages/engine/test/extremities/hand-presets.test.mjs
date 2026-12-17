import test from 'node:test'
import assert from 'node:assert/strict'
import {captureHands,validateHands,applyHands,sameHands} from '../../src/extremities/hand-presets.js'
import {handFields} from '../../src/extremities/hand-detail.js'
import {captureFeet,validateFeet} from '../../src/extremities/foot-presets.js'
import {digitControls} from '../../src/extremities/controls.js'
import {project} from '../../src/app/models.js'
import {normalizeProject} from '../../src/app/storage.js'

const field=handFields[0]
const source=()=>({
  pose:'a',angles:{hand_r:[7,-12,15],index_02_l:[3,2,1]},
  digits:{
    fingerPlates:100,thumbRoll:4,indexWidth:-11,toePlateTint:13,
    left:{pinkyLength:9,indexWidth:0,indexJointWidth:8,indexPip:17,grip:21,
      wristFlex:6,wristWidth:-7,fingerPlateBlue:114,fingerPlateEdge:6.7,middleNailTilt:-2,
      relax:{enabled:true,curl:[3,4,5,6,7],tip:29}},
    right:{middleWidth:12,indexMcp:8,wristDeviation:5,bigtoeWidth:3}
  },
  look:{handDetail:{left:{[field.id]:field.max}},footDetail:{right:{veins:71}},
    skin:'#abcdee',nailColor:'#ff314f',light:'daylight',shade:'wire'}
})

test('hand presets capture only local shape, nails, surface and finger gesture',()=>{
  const s=source(),pair=captureHands(s),single=captureHands(s,'left')
  assert.deepEqual(single.left,single.right)
  assert.notEqual(single.left.digits,single.right.digits)
  assert.notEqual(single.left.detail,single.right.detail)
  assert.deepEqual(pair.left.digits,{thumbRoll:4,indexPip:17,grip:21,wristWidth:-7,indexWidth:0,
    indexJointWidth:8,middleNailTilt:-2,pinkyLength:9,fingerPlates:100,fingerPlateBlue:114,fingerPlateEdge:6.7})
  assert.deepEqual(pair.right.digits,{thumbRoll:4,indexMcp:8,indexWidth:-11,middleWidth:12,fingerPlates:100})
  assert.equal(pair.left.detail[field.id],field.max)
  assert.equal(pair.right.detail,null)
  assert.deepEqual(validateHands(pair),pair)
  assert.throws(()=>validateFeet(pair))
  assert.throws(()=>validateHands(captureFeet(s)))
})

test('each registered hand dimension and plate setting survives transfer, serialization and reload',()=>{
  const s=project('asian')
  for(const {area,kind,id,min,max} of digitControls){
    if(area!=='Hands'||kind!=='shape')continue
    s.digits.left[id]=min
    s.digits.right[id]=max
  }
  s.look.handDetail={left:{[field.id]:field.min},right:{[field.id]:field.max}}
  const identity=captureHands(s)
  const next=project('asian')
  applyHands(next,identity)
  const restored=normalizeProject(JSON.parse(JSON.stringify(next)))
  assert.deepEqual(captureHands(restored),identity)
  assert.equal(sameHands(restored,identity),true)
  for(const {id,area,kind,min,max} of digitControls){
    if(area!=='Hands'||kind!=='shape')continue
    assert.equal(restored.digits.left[id],min,id)
    assert.equal(restored.digits.right[id],max,id)
  }
})

test('single-side apply keeps all gestures by default and even opt-in pose leaves the wrist, arm and other limb alone',()=>{
  const s=source(),before=structuredClone(s),identity=captureHands(source(),'left')
  assert.equal(applyHands(s,identity,'right'),s)
  assert.equal(sameHands(s,identity,'right'),true)
  assert.equal(sameHands(s,identity,'right',{pose:true}),false)
  const expected=structuredClone(before)
  delete expected.digits.right.middleWidth
  Object.assign(expected.digits.right,{wristWidth:-7,indexWidth:0,indexJointWidth:8,middleNailTilt:-2,
    pinkyLength:9,fingerPlates:100,fingerPlateBlue:114,fingerPlateEdge:6.7})
  expected.look.handDetail.right=identity.right.detail
  assert.deepEqual(s,expected)
  applyHands(s,identity,'right',{pose:true})
  delete expected.digits.right.indexMcp
  Object.assign(expected.digits.right,{thumbRoll:4,indexPip:17,grip:21})
  assert.deepEqual(s,expected)
  assert.equal(sameHands(s,identity,'right',{pose:true}),true)
  s.look.handDetail.right[field.id]=field.min
  assert.equal(identity.right.detail[field.id],field.max)
  assert.equal(sameHands(s,identity,'right'),false)
})

test('an empty hand clears stale detail and overrides shared dimensions without changing the other side',()=>{
  const s=source(),retained=captureHands(s,'right'),empty=captureHands({})
  applyHands(s,empty,'left')
  assert.equal(s.digits.left.fingerPlates,0)
  assert.equal(s.digits.left.indexWidth,0)
  assert.equal(s.digits.left.indexJointWidth,undefined)
  assert.equal(s.look.handDetail,undefined)
  assert.equal(s.digits.left.grip,21)
  assert.equal(sameHands(s,empty,'left'),true)
  assert.deepEqual(captureHands(s,'right'),retained)
})

test('invalid input never partially changes a hand pair and bounds do not rewrite the original preset',()=>{
  const s=source(),before=structuredClone(s),identity=captureHands(s)
  for(const alter of [
    p=>p.version=22,p=>p.right=null,p=>p.right.relax={},p=>p.left.digits=Object.create({grip:5}),
    p=>p.right.digits.wristTurn=8,p=>p.left.digits.baltoe=23,p=>p.left.digits.toePlates=100,
    p=>p.right.digits.palmWidth=Infinity,p=>p.left.detail[field.id]='7',p=>p.right.detail={rogue:5}
  ]){
    const edited=structuredClone(identity)
    alter(edited)
    assert.throws(()=>applyHands(s,edited))
    assert.deepEqual(s,before)
  }
  assert.throws(()=>applyHands(s,identity,'pair'))
  identity.left.digits.fingerPlateEdge=700
  identity.left.detail[field.id]=field.min-1000
  const bounded=validateHands(identity)
  assert.equal(bounded.left.digits.fingerPlateEdge,15)
  assert.equal(bounded.left.detail[field.id],field.min)
  assert.equal(identity.left.digits.fingerPlateEdge,700)
})
