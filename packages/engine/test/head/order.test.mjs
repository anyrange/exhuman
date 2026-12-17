import {test} from 'node:test'
import assert from 'node:assert/strict'
import {alignNeck,blendSources,checkFaceSteps,commitBlend,latestSources,removeBlendStep,setBlendMode,setFaceBlend} from '../../src/head/operations.js'
const donors=weight=>[{preset:'noa',weight},{preset:'mira',weight:0}]
const base=()=>({preset:'lena',symmetry:true,blendMode:'both',blend:{}})
const apply=(h,id,w,restart=false)=>setFaceBlend(h,structuredClone(h),id,donors(w),{restart})

test('A gesture samples its starting state and returning to zero restores every field',()=>{
  const h=base()
  apply(h,'global',.42)
  h.regionEdits={nose:[1,.21,0,-.16,0,0,0,1]}
  const before=structuredClone(h)
  for(const weight of [.1,.44,.66,.31,.02])setFaceBlend(h,before,'nose',donors(weight),{restart:true})
  assert.equal(h.appliedBlends.length,1)
  assert.equal(h.appliedBlends[0].blend.global[0].weight,.42)
  assert.equal(h.blend.nose[0].weight,.02)
  setFaceBlend(h,before,'nose',donors(0),{restart:true})
  assert.deepEqual(h,before)
})
test('A second blend locks previous transforms and leaves the undo checkpoint isolated',()=>{
  const h=base()
  h.strokes={a:{marker:19}}
  apply(h,'global',.32)
  assert.equal(h.appliedBlends.length,1)
  h.symmetry=false
  setBlendMode(h,'global','features')
  const previous=structuredClone(h)
  setFaceBlend(h,previous,'nose',donors(.1),{restart:true})
  assert.equal(h.appliedBlends[1].blendSides.global,true)
  assert.equal(h.appliedBlends[1].blendModes.global,'features')
  assert.equal(h.blendSides.nose,false)
  h.appliedBlends[0].strokes.a.marker=22
  assert.equal(previous.appliedBlends[0].strokes.a.marker,19)
  commitBlend(h,h)
  assert.deepEqual(h.blend,{})
  assert.deepEqual(blendSources(h,'nose'),donors(0))
  assert.deepEqual(latestSources(h),donors(0))
  assert.doesNotThrow(()=>checkFaceSteps(JSON.parse(JSON.stringify(h))))
})
test('Neck alignment is reversible, idempotent and separate from donor history',()=>{
  const h=base()
  apply(h,'global',.75)
  alignNeck(h,structuredClone(h))
  assert.equal(h.appliedBlends.length,2)
  alignNeck(h,structuredClone(h))
  assert.equal(h.appliedBlends.length,2)
  assert.deepEqual(h.appliedBlends[1],{resetNeck:true})
  assert.deepEqual(latestSources(h),donors(0))
  assert.doesNotThrow(()=>checkFaceSteps(h))
  removeBlendStep(h,1);assert.equal(h.appliedBlends.length,1)
  removeBlendStep(h,0);assert.equal(h.appliedBlends,undefined)
})
test('Invalid saved operations are rejected before evaluation',()=>{
  for(const op of [{wrong:true},{resetNeck:false},{pair:3},{blend:{nose:donors(8)}},{blend:{nose:donors(NaN)}},{blend:{nose:donors(.5).concat(donors(0))}}])
    assert.throws(()=>checkFaceSteps({appliedBlends:[op]}))
  assert.throws(()=>checkFaceSteps({appliedBlends:Array(513).fill({})}))
})
