import {test} from 'node:test'
import assert from 'node:assert/strict'
import {HEAD} from '../../src/head/archive.js'
import {fitFingerAngles,motionMetric} from '../../src/rig/body-fit.js'

const poses=['stride','squat','contrapposto','reach','relaxed','t']
const samples=poses.flatMap(id=>Array.from({length:8},(_,i)=>fitFingerAngles(id,i+1)))

test('finger calibration reuses the motion sweep without changing wrist, arm or toe channels',()=>{
  assert.equal(samples.length,48)
  for(const [i,angles] of samples.entries()){
    if(i%2===0){assert.equal(angles,undefined);continue}
    for(const name of Object.keys(angles))assert.match(name,/^(thumb|index|middle|ring|pinky)_/)
  }
  for(const side of ['l','r']){
    const bends=samples.map(a=>a?.['index_02_'+side]?.[2]??0)
    assert.ok(Math.min(...bends)<-5)
    assert.ok(Math.max(...bends)>50)
  }
})

function fixture(names,jointIds,weights,count){
  const bones=names.map(name=>({name})),rig={bones,count:bones.length,bodyRows:[]}
  const offsets=new Uint32Array(HEAD+count+1)
  for(let i=1;i<=count;i++)offsets[HEAD+i]=i*weights.length/count
  const model={positions:new Float32Array(3*(HEAD+count)),skin:{jointIds,weights,offsets}}
  return {rig,model}
}

function identityPalette(count){
  const frame=new Float64Array(12*count)
  for(let i=0;i<frame.length;i+=12)frame[i]=frame[i+5]=frame[i+10]=1
  return frame
}

test('the four-weight fit keeps a small influence that moves independently in a fist',async()=>{
  const names=['index_01_l','index_metacarpal_l','hand_l','middle_01_l','index_02_l']
  const {rig,model}=fixture(names,[0,1,2,3,4],[.34,.27,.22,.12,.05],1)
  async function fit(gestures){
    const basis=[...samples,...Array(5)].map(a=>{
      const frame=identityPalette(names.length)
      // Only the last joint translates this synthetic point as the finger curls.
      if(gestures)frame[12*4+3]=.0004*(a?.index_02_l?.[2]??0)
      return frame
    })
    await motionMetric(rig,model,basis).body()
    return rig.bodyRows[HEAD]
  }
  const before=await fit(false),after=await fit(true)
  assert.ok(!before.some(([id])=>id===4))
  assert.ok(after.length<=4)
  assert.ok(Math.abs(after.find(([id])=>id===4)[1]-.05)<.001)
})

test('Idle receives extra weight only when a finger is the strongest influence',()=>{
  const names=['index_01_l','hand_l','foot_r','ball_r']
  const {rig,model}=fixture(names,[0,1,1,0,2,3],[.8,.2,.8,.2,.8,.2],3)
  const basis=Array.from({length:53},()=>{
    const frame=identityPalette(names.length)
    frame[3]=frame[2*12+3]=.001
    return frame
  })
  const metric=motionMetric(rig,model,basis)
  for(const [i,[first,second]] of [[0,1],[1,0],[2,3]].entries()){
    const g=new Float64Array(4)
    metric.add(HEAD+i,[[first,.8],[second,.2]],2,g)
    const expected=.2**2*(i===0?48+4*5:53)
    assert.ok(Math.abs(g[0]-expected)<1e-8)
  }
})
