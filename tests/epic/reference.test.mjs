import test from 'node:test'
import assert from 'node:assert/strict'
import {rig} from '../../scripts/qa/shape.mjs'
import {project,calculate} from '../../src/app/models.js'
import {normalizeProject} from '../../src/app/storage.js'
import {designControls} from '../../src/epic/design.js'
const b=await rig(),native=b.native
// Independent check of the local (unit-gain) and bilateral GUI mapping.
function prior(key){
  const seed=native.evaluate(undefined,b.presets[key]??{}).raw
  return seed.map((v,i)=>v+Math.fround(designControls[key]?.[b.rawNames[i].replace('_r_','_l_')]??0))
}
test('Native symmetric identity offsets use the packed model mapping and leave the input intact',()=>{
  const seed=prior('neutral'),copy=seed.slice()
  const offsets={local_spine_03_3:.2,local_thigh_l_4:-.25,global_1:.7}
  const actual=native.identityControls(seed,offsets)
  const space=b.fitter.fitter
  const expected=space.toRaw(native.identityNames.map(k=>offsets[k]??0))
  for(let i=0;i<seed.length;i++)assert.ok(Math.abs(actual[i]-seed[i]-expected[i])<1e-6)
  assert.deepEqual(seed,copy)
  assert.throws(()=>native.identityControls(seed,{missing:1}))
  assert.throws(()=>native.identityControls(seed,{global_1:NaN}))
})
test('All studio designs start with the Creator solve and open without measurement locks',()=>{
  for(const key of Object.keys(b.presets)){
    const s=project(key)
    assert.deepEqual(s.targets,{})
    const raw=prior(key)
    const state=native.evaluate(raw,{},{initial:raw,solve:false})
    const m=calculate(b,s)
    assert.deepEqual(m.raw,state.raw,key)
    assert.deepEqual(m.creatorValues,state.values,key)
    if(!s.custom){
      const bind=b.fitter.evaluate(state)
      assert.deepEqual(m.restPositions,bind.positions,key)
      assert.deepEqual(m.restJoints,bind.joints,key)
    }
  }
})
test('Opening, saving and posing the reference template never injects sculpt or pose adjustments',()=>{
  const s=normalizeProject(project('asian'))
  assert.deepEqual(s.detail,{})
  assert.deepEqual(s.angles,{})
  assert.equal(s.custom,false)
  assert.equal(s.clean,false)
  for(const pose of ['a','relaxed','t']){
    const view=calculate(b,{...s,pose}).positions.slice()
    const direct=b.evaluate({},pose,{sourceRaw:prior('asian'),reference:true,clean:false,correctives:true,surfaceRelief:false})
    assert.deepEqual(view,direct.positions)
  }
})
test('Native blending, manual edits and intervening solver calls use the intended prior',()=>{
  const a=prior('asian'),d=prior('neutral')
  const mixed=a.map((x,i)=>x+.25*(d[i]-x))
  const s=project('asian')
  s.blend={amount:25,raw:Array.from(d),region:'Whole'}
  const targets={1:85,23:23}
  const expected=native.evaluate(mixed,targets)
  calculate(b,s)
  native.evaluate(undefined,{0:184,4:93})
  const edited=calculate(b,{...s,targets},{continueFit:true})
  assert.deepEqual(edited.raw,expected.raw)
  assert.deepEqual(edited.creatorValues,expected.values)
  const loaded=calculate(b,{...s,targets,solved:Array.from(edited.raw)})
  assert.deepEqual(loaded.raw,edited.raw)
})
test('A repeat drag uses Creator state and releasing every pin restores the identical design',()=>{
  for(const key of ['neutral','asian']){
    const s=project(key)
    const seed=prior(key)
    native.evaluate(seed,{1:91})
    const expected=native.evaluate(seed,{1:92},{follow:true})
    const original=calculate(b,s).restPositions.slice()
    calculate(b,{...s,targets:{1:91}})
    const update=calculate(b,{...s,targets:{1:92}},{continueFit:true})
    assert.deepEqual(update.raw,expected.raw)
    const reset=calculate(b,s,{continueFit:true})
    assert.deepEqual(reset.raw,seed)
    assert.deepEqual(reset.restPositions,original)
  }
})
