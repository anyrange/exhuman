import {test} from 'node:test'
import assert from 'node:assert/strict'
import {streamHair,joinStreamHair} from '../../src/motion/sitting-hair.js'
import {buildFrames} from '../../src/hair-studio/locks/frames.js'
import {settings} from '../../src/hair-studio/curves.js'
import {packStreamHair,prepareStreamBody} from '../../src/motion/sitting-store.js'
import {unpackLockMotion} from '../../src/hair-studio/locks/codec.js'

const vec=x=>Float32Array.of(x,0,0)
const input={body:{anchor:vec(0)},model:{head:{}},groom:{rig:{}}}
const layouts=[{meshes:[{index:Uint16Array.of(0,1,2)}]}]
function page(start,end){
  const samples=Array.from({length:end-start+1},(_,i)=>({
    id:0,positions:[Float32Array.of(i+start,0,0,0,0,0),vec(1),null,null,null,null,vec(20+i+start)]
  }))
  return {samples,layouts}
}

// Integrate an observable scalar state. A changed clock, lost twist, missing
// garment or duplicate boundary step will all disagree with the single pass.
function counter(){
  const delta=new Float32Array(4)
  function advance(frame,t,layers){
    assert.equal(frame.positions.length,3)
    assert.equal(layers[0].positions[0],frame.positions[0]+20)
    assert.equal(layers[0].index,layouts[0].meshes[0].index)
    delta[0]+=frame.positions[0]
    delta[1]=t
    delta[2]++
    delta[3]+=.01
    return delta.slice()
  }
  return Object.assign(advance,{delta,support:()=>Uint8Array.of(delta[2]),snapshot:()=>delta.slice(),restore:s=>delta.set(s)})
}

test('streamed rig resumes exactly from the shared key after seek, reorder and restart',async()=>{
  for(const span of [10,15]){
    const length=(span*2-.6)/10,fit=streamHair(input,10,length,counter)
    const all=page(0,2*span),a=page(0,span),b=page(span,2*span)
    await fit(all,0)
    const checkpoint=await fit(a,0)
    assert.equal(checkpoint.anchored,true)
    const [cold,end]=await Promise.all([fit(page(span+1,span+2),span+1),fit(b,span,structuredClone(checkpoint))])
    assert.equal(cold.anchored,false)
    await assert.rejects(fit(b,span,cold),/checkpoint/)
    assert.equal(end.anchored,true)
    assert.deepEqual(a.samples.at(-1).motion,b.samples[0].motion)
    assert.deepEqual(b.samples,all.samples.slice(span))
    assert.equal(b.samples.at(-1).motion[1],Math.fround(length))
    assert.ok(b.samples.every(s=>!s.contact&&!s.contactSize))
    const replay=page(span,span*2)
    await streamHair(input,10,length,counter)(replay,span,structuredClone(checkpoint))
    assert.deepEqual(replay.samples,b.samples)
  }
})

test('reverse joins smooth independent runs without mutating persisted samples or accumulating drift',async()=>{
  const fit=streamHair(input,10,3,counter)
  const a=page(0,10),b=page(10,20)
  await fit(b,10)
  await fit(a,0)
  const saved=structuredClone(a.samples),view=a.samples.map(s=>({...s}))
  assert.notDeepEqual(view.at(-1).motion,b.samples[0].motion)
  joinStreamHair(view,b.samples,10)
  assert.deepEqual(view.at(-1).motion,b.samples[0].motion)
  assert.deepEqual(view.at(-1).support,b.samples[0].support)
  assert.notDeepEqual(view.at(-2).motion,saved.at(-2).motion)
  assert.deepEqual(view.slice(0,-3),saved.slice(0,-3))
  const once=structuredClone(view)
  joinStreamHair(view,b.samples,10)
  assert.deepEqual(view,once)
  assert.deepEqual(a.samples,saved)
})

test('actual lock solver preserves velocity, twist and fractional time through a cloned checkpoint',async()=>{
  // The four skull landmarks used by the portrait transform.
  const anchor=new Float32Array(16000*3),landmarks=[9958,15954,2949,2970]
  for(const [i,id] of landmarks.entries()){
    anchor.set([[.1,1.61,0],[-.1,1.61,0],[0,1.75,0],[0,1.5,0]][i],3*id)
  }
  const out=new Float32Array(72)
  for(let j=0;j<24;j++)out.set([.123,1.715-.012*j,.016],j*3)
  const frames=buildFrames({out,ids:[0],holds:[.28],zones:[2],cut:'custom'},{groups:[[0]],representatives:[0]})
  const rig={frames,parent:new Uint16Array(1),parentCount:1}
  const actor={body:{anchor,triangles:new Uint16Array()},model:{head:{anchor}},
    groom:{rig,settings:{...settings('waves'),wind:12}}}
  function segment(start,end){
    const data=page(start,end)
    data.layouts=[{meshes:[]}]
    data.samples.forEach((s,i)=>{
      const p=anchor.slice()
      for(const id of landmarks)p[id*3]+=.012*Math.sin((i+start)*.3)
      s.positions=[p,anchor]
    })
    return data
  }
  const solver=()=>streamHair(actor,25,.817)
  const all=segment(0,21),left=segment(0,15),right=segment(15,21)
  for(const data of [all,left,right])prepareStreamBody(data)
  const expected=await solver()(all,0)
  const snapshot=structuredClone(await solver()(left,0))
  const packed=packStreamHair(left,rig)
  assert.ok(packed.every(packet=>packet instanceof Int16Array))
  assert.deepEqual(unpackLockMotion(packed.at(-1)),left.samples.at(-1).motion)
  assert.deepEqual(snapshot.support,left.samples.at(-1).support)
  const resumed=await solver()(right,15,snapshot,()=>true)
  assert.equal(resumed.state.state.steps,Math.floor((.817+1/25)*60))
  assert.deepEqual(resumed,expected)
  for(const [i,sample] of right.samples.entries()){
    assert.equal(sample.motion.length,24*4)
    assert.ok(sample.motion.every(Number.isFinite))
    assert.deepEqual(sample.motion,all.samples[i+15].motion)
    assert.equal(sample.support.byteLength,81*97*4)
    assert.deepEqual(sample.support,all.samples[i+15].support)
  }
  packStreamHair(right,rig)
  assert.deepEqual(left.samples.at(-1).motion,right.samples[0].motion)
  for(const [i,s] of right.samples.entries())for(const [j,v] of s.motion.entries()){
    const step=j%4===3?1/32768:1/65536
    assert.ok(Math.abs(v-all.samples[i+15].motion[j])<=step/2+1e-6)
  }
  assert.notDeepEqual(right.samples[0].motion,right.samples.at(-1).motion)
})
