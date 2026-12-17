import test from 'node:test'
import assert from 'node:assert/strict'
import {exposureClassifier} from '../../src/hair-studio/locks/exposure.js'
import {N,stride} from '../../src/hair-studio/curves.js'

const front=[[1,0,0],[0,1,0],[0,0,1]]
const side=[[0,0,-1],[0,1,0],[1,0,0]]

function curtain(n){
  const ids=new Uint16Array(n),out=new Float32Array(n*stride)
  // One dense strip under several coincident guide IDs. Viewing along
  // its thin axis turns the entire strip into a visible contour.
  for(let i=0;i<n;i++){
    ids[i]=i%7
    for(let j=0;j<N;j++){
      out.set([(i/n-.5)*.036,1.68-.012*j,.08+((i*13%11)/11-.5)*.001],i*stride+j*3)
    }
  }
  const rig={parent:new Uint16Array(1)},fiberLocks=new Uint16Array(n)
  return {input:{ids,out},rig,fiberLocks}
}

test('the exposure bake keeps true contour knots and samples the hairline and tapered cut',()=>{
  const n=2400,{input,rig,fiberLocks}=curtain(n)
  const before=input.out.slice()
  const select=exposureClassifier(input,rig,fiberLocks)
  const result=new Uint8Array(n*6).fill(255)
  select(...front,result)
  assert.ok(result.every(x=>x===0||x===1))
  assert.ok(result.filter((x,i)=>i%6===2&&!x).length>.7*n)
  assert.equal(result[2],1)
  assert.equal(result[(n-1)*6+2],1)
  // A low-opacity tip is not automatically a flyaway. A uniform curtain
  // has many overlapping tips, so spend a fraction of the budget there.
  const roots=result.filter((x,i)=>i%6===0&&x).length
  const tips=result.filter((x,i)=>i%6===5&&x).length
  assert.ok(roots>.1*n&&tips>.1*n)
  assert.ok(roots+tips<.8*n)
  assert.ok(result.filter(Boolean).length<=Math.round(.12*result.length))
  const expected=result.slice()
  select(...side,result)
  // Even a one-cell-wide projection gets a sparse outline, not every
  // hidden copy. Priority remains coherent along repeated visible paths.
  assert.ok(result.filter(Boolean).length<=Math.round(.12*result.length))
  assert.ok(result.some((x,i)=>x&&i%6===1&&result[i+1]&&result[i+2]))
  assert.notDeepEqual(result,expected)
  select(...front,result)
  assert.deepEqual(result,expected)
  assert.deepEqual(input.out,before)
})

test('a single asymmetric excursion keeps its own block in dense fiber order',()=>{
  const n=2400,{input,rig,fiberLocks}=curtain(n)
  const i=1213
  input.out[i*stride+3*10]+=.05
  const result=new Uint8Array(n*6)
  exposureClassifier(input,rig,fiberLocks)(...front,result)
  assert.equal(result[i*6+2],1)
  assert.equal(result[i*6+1],0)
  assert.equal(result[i*6+3],0)
  assert.equal(result[(i+7)*6+2],0)
})

test('long, isolated strands stay visible on every block and reject mismatched buffers',()=>{
  const {input,rig,fiberLocks}=curtain(1)
  input.out[stride-2]=-3
  const select=exposureClassifier(input,rig,fiberLocks)
  const output=new Uint8Array(6)
  select(...front,output)
  assert.ok(output.every(x=>x===1))
  assert.throws(()=>select(...front,output.subarray(1)),/block count/)
  assert.throws(()=>exposureClassifier(input,rig,new Uint16Array()),/paths/)
  assert.throws(()=>exposureClassifier(input,rig,Uint16Array.of(1)),/lock/)
})

test('the visible layer wins over an occluded sheet in the same projection',()=>{
  const n=1800,{input,rig,fiberLocks}=curtain(n)
  for(let i=0;i<n;i++)for(let j=0;j<N;j++){
    const k=i*stride+3*j
    input.out[k]=(Math.floor(i/2)/(n/2)-.5)*.036
    input.out[k+2]=i%2 ? .092 : .042
  }
  const select=exposureClassifier(input,rig,fiberLocks)
  const flags=new Uint8Array(n*6)
  select(...front,flags)
  const near=flags.filter((x,i)=>x&&i%12>=6).length
  const hidden=flags.filter((x,i)=>x&&i%12<6).length
  assert.ok(near>4*hidden)
})

test('a real part gap attracts detail even when displaced from the center',()=>{
  const n=1800,{input,rig,fiberLocks}=curtain(n)
  for(let i=0;i<n;i++)for(let j=0;j<N;j++){
    const k=i*stride+3*j
    input.out[k]+=.025+(i>=n/2 ? .009 : 0)*Math.max(0,1-j/6)
    // Stagger root heights so there is no single horizontal cut line.
    input.out[k+1]+=(i%23)*.001
  }
  const flags=new Uint8Array(n*6)
  exposureClassifier(input,rig,fiberLocks)(...front,flags)
  let part=0,interior=0
  for(let i=0;i<n;i++){
    if(Math.abs(i-n*.5)<100)part+=flags[i*6]
    if(Math.abs(i-n*.25)<100)interior+=flags[i*6]
  }
  assert.ok(part>interior*2)
})
