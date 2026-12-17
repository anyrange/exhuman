import test from 'node:test'
import assert from 'node:assert/strict'
import {read,rig} from '../../scripts/qa/shape.mjs'
import {createNativeBody} from '../../src/epic/native.js'
import {project,calculate} from '../../src/app/models.js'
import {normalizeProject} from '../../src/app/storage.js'
import {identityKey} from '../../src/rig/schema.js'

const body=await rig()
const reference=await createNativeBody(body)
const limits=reference.ranges()[27]
function match(m,n){
  assert.deepEqual(m.raw,n.raw)
  assert.deepEqual(m.creatorValues,n.values)
}
test('Creator sends all constraints through the original staged fit, including a continuous Fat drag',()=>{
  for(const key of ['neutral','asian']){
    const s=project(key)
    s.ranges.creatorFit=true
    const prior=calculate(body,{...s,ranges:{}}).raw.slice()
    const opening=calculate(body,s)
    match(opening,reference.evaluate(prior,{}, {solve:false}))
    const height=opening.creatorValues[0]
    const pins={0:height}
    const steps=[pins,...[0,-1,-2,limits.min,limits.max].map(v=>({...pins,27:v})),{...pins,27:-.9,4:64},pins,{}]
    for(const [i,targets] of steps.entries()){
      s.targets=targets
      const expected=reference.evaluate(prior,targets,{follow:i>0,solve:true})
      const m=calculate(body,s,{continueFit:i>0})
      match(m,expected)
    }
  }
})
test('a mode change invalidates the cached pinned fit, preserves limits and survives reopen',()=>{
  const s=project('asian')
  const prior=calculate(body,s).raw.slice()
  const initialKey=identityKey(s)
  s.ranges.creatorFit=true
  assert.equal(identityKey(s),initialKey)
  s.targets={0:154,27:limits.min}
  const nativeKey=identityKey(s)
  const m=calculate(body,s)
  const expected=reference.evaluate(prior,s.targets)
  match(m,expected)
  const settings={height:154,target:154}
  s.ranges.creatorFit=false
  assert.notEqual(identityKey(s),nativeKey)
  assert.deepEqual(body.native.ranges({...settings,...s.ranges}),reference.ranges(settings))
  const adjusted=calculate(body,s,{continueFit:true})
  assert.notDeepEqual(adjusted.raw,expected.raw)
  assert.ok(Math.abs(adjusted.creatorValues[27]-limits.min)<.001)
  s.ranges.creatorFit=true
  match(calculate(body,s,{continueFit:true}),expected)
  const reopened=normalizeProject({...s,solved:Array.from(expected.raw)})
  assert.equal(reopened.ranges.creatorFit,true)
  match(calculate(body,reopened),expected)
  const invalid=normalizeProject({...s,ranges:{creatorFit:'true'}})
  assert.equal(invalid.ranges.creatorFit,false)
})
