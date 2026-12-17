import assert from 'node:assert/strict'
import test from 'node:test'
import {N,stride} from '../../src/hair-studio/curves.js'
import {bakeOptics} from '../../src/hair-studio/locks/optics.js'

// A thin vertical wisp beside a dense curtain. T points down, N right, B forward.
function fitted(x=.015,z=0,n=100){
  const out=new Float32Array((n+1)*stride)
  const centers=new Float32Array(2*stride),normals=centers.slice(),binormals=centers.slice()
  for(let i=0;i<2*N;i++){
    centers.set([i<N?0:x,1.7-.01*(i%N),i<N?0:z],i*3)
    normals[i*3]=binormals[i*3+2]=1
  }
  out.set(centers)
  for(let i=2;i<=n;i++)out.set(centers.subarray(stride),i*stride)
  const groups=[[0],Array.from({length:n},(_,i)=>i+1)]
  const frames={centers,normals,binormals,radii:new Float32Array(4*N).fill(.002)}
  return [{out},{groups},frames]
}

const middle=({visibility})=>Array.from(visibility.subarray(4*12,4*13))

test('directional light reach follows the signed axes of the fitted lock',()=>{
  for(const [channel,[x,z]] of [[.015,0],[-.015,0],[0,.015],[0,-.015]].entries()){
    const result=bakeOptics(...fitted(x,z))
    assert.ok(result.visibility instanceof Uint8Array)
    assert.equal(result.visibility.length,2*N*4)
    const light=middle(result)
    assert.ok(light[channel]<140)
    assert.ok(light.every((value,d)=>d===channel||value>=250))
  }
})

test('increasing the local fiber count darkens a probe, distant curtains leave it clear',()=>{
  const sample=(distance,n)=>middle(bakeOptics(...fitted(distance,0,n)))[0]
  assert.ok(sample(.015,200)<sample(.015,100))
  assert.ok(sample(.015,100)<sample(.015,20))
  assert.ok(sample(.08,200)>=250)
})

test('visibility stays reusable through dye changes and follows frames on both locks',()=>{
  const [input,clusters,frames]=fitted()
  const copy=input.out.slice()
  const before=bakeOptics(input,clusters,frames)
  assert.deepEqual(bakeOptics({...input,hairColor:'#ce9c67',gloss:96},clusters,frames),before)
  const reversed=bakeOptics(input,clusters,{...frames,normals:frames.normals.map(v=>-v),
    binormals:frames.binormals.map(v=>-v)})
  for(let i=0;i<before.visibility.length;i++)assert.equal(before.visibility[i],reversed.visibility[i^1])
  assert.deepEqual(input.out,copy)
  assert.deepEqual(bakeOptics({out:new Float32Array()},{groups:[]},{}).visibility,new Uint8Array())
})
