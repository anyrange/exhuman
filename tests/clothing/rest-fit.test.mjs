import test from 'node:test'
import assert from 'node:assert/strict'
import {restFit,restQueue} from '../../src/clothing/rest-fit.js'

const pose=[0,0,0,1],key='1'.repeat(24)
const saved={key,rotations:pose}
test('a temporary settle is pose-specific and never replaces an explicit bake',()=>{
  const rest=restFit()
  assert.equal(rest.choose(null,key,pose),null)
  assert.ok(rest.needed)
  rest.apply(saved)
  assert.equal(rest.choose(null,key,pose),saved)
  assert.equal(rest.needed,false)
  const explicit={...saved}
  assert.equal(rest.choose(explicit,key,pose),explicit)
  assert.equal(rest.needed,false)
  rest.choose(null,key,[0,.1,0,.995])
  assert.ok(rest.needed)
  assert.equal(rest.choose(null,'2'.repeat(24),pose),null)
  assert.ok(rest.needed)
  rest.skip()
  rest.choose(null,'2'.repeat(24),pose)
  assert.equal(rest.needed,false)
})

test('queued rest jobs run serially and stale results are discarded',async()=>{
  let ready=true,calls=0,redraws=0
  const records=['skirt','sweater'].map(type=>{
    const rest=restFit()
    rest.choose(null,key,pose)
    return {item:{type},instance:{rest,pinIndices:()=>[],bakeInput:()=>({valid:()=>ready})}}
  })
  const queue=restQueue({instances:()=>records,allowed:()=>true,busy:()=>false,redraw(){redraws++},
    solve:async()=>{calls++;return saved},failed(e){throw e}})
  try{
    const first=queue.run()
    await queue.run()
    assert.equal(calls,1)
    await first
    assert.equal(redraws,1)
    ready=false
    await queue.run()
    assert.equal(calls,2)
    assert.equal(redraws,1)
    assert.ok(records[1].instance.rest.needed)
  }finally{queue.stop()}
})

test('changing pose cancels the in-flight solve before it can attach to the next pose',async()=>{
  const rest=restFit()
  rest.choose(null,key,pose)
  let valid=true
  const item={type:'skirt'}
  const record={item,instance:{rest,pinIndices:()=>[],bakeInput:()=>({valid:()=>valid})}}
  const queue=restQueue({instances:()=>[record],allowed:()=>true,busy:()=>false,
    solve:(_item,_job,signal)=>new Promise(resolve=>signal.addEventListener('abort',()=>resolve(saved))),
    redraw:()=>assert.fail('stale frame rendered'),failed:e=>assert.fail(e)})
  try{
    const started=queue.run()
    valid=false
    rest.choose(null,key,[.6,0,0,.8])
    await started
    assert.equal(rest.preview,null)
    assert.ok(rest.needed)
  }finally{queue.stop()}
})

test('a pending or failed fit retains compatible offsets across Save, never a different mesh',()=>{
  const fit=restFit(),next=key.slice(0,16)+'2'.repeat(8)
  const drape={...saved,offsets:'AAAAAAAA'}
  fit.choose(null,key,pose,3)
  fit.apply(drape)
  assert.equal(fit.choose(null,next,pose,3),drape)
  assert.ok(fit.needed)
  const cache=structuredClone(fit.snapshot())
  const restored=restFit()
  restored.apply(cache.preview)
  assert.deepEqual(restored.choose(null,next,pose,3),drape)
  assert.ok(restored.needed)
  restored.skip(Error('Could not finish'))
  assert.deepEqual(restored.choose(null,next,pose,3),drape)
  assert.equal(restored.needed,false)
  assert.equal(restored.choose(null,next,pose,6),null)
  assert.equal(fit.choose(null,'3'.repeat(24),pose,3),null)
  assert.ok(fit.needed)
})

test('finishing during Save reuses the completed bake after the lock clears',async()=>{
  const rest=restFit()
  rest.choose(null,key,pose)
  let saving=false,calls=0,redraws=0
  const record={item:{id:'skirt'},instance:{rest,pinIndices:()=>[],bakeInput:()=>({valid:()=>true})}}
  const queue=restQueue({instances:()=>[record],allowed:()=>true,busy:()=>saving,
    solve:async()=>{calls++;saving=true;return saved},
    redraw(){redraws++},failed:e=>assert.fail(e)})
  try{
    const started=queue.run()
    await new Promise(resolve=>setTimeout(resolve,10))
    assert.equal(redraws,0)
    saving=false
    await started
    assert.equal(redraws,1)
    assert.equal(calls,1)
    assert.equal(rest.preview,saved)
  }finally{queue.stop()}
})

test('a pre-update drape migrates only when the original full mesh still matches',async()=>{
  const {fullFitKey}=await import('../../src/clothing/drape.js')
  const points=new Float32Array([1,0,0])
  const previous={...saved,key:fullFitKey(points)+key.slice(8),offsets:'AAAAAAAA'}
  const rest=restFit()
  rest.apply(previous)
  assert.equal(rest.choose(null,key,pose,3,points).key,key)
  assert.ok(!rest.needed)
  const other=restFit()
  other.apply(previous)
  other.choose(null,key,pose,3,new Float32Array([0,0,0]))
  assert.ok(other.needed)
})
