import test from 'node:test'
import assert from 'node:assert/strict'
import {N,stride,settings,validateGroom} from '../../src/hair-studio/curves.ts'
import {trimFibers,fiberKey,commitTrim} from '../../src/hair-studio/trim.ts'
import {followerContacts} from '../../src/hair-studio/follower-contact.ts'

const base={src:new Float32Array(stride)}
const line=(x,depth=1)=>Float32Array.from({length:stride},(_,i)=>[x,Math.floor(i/3)*2,depth][i%3])
function projection(...locks){
  const points=Float32Array.of(...locks.flatMap(p=>[...p]))
  return {base,points,depth:()=>Infinity,zones:[1],fibers:{out:points,ids:new Uint16Array(locks.length)}}
}
test('subsampled imported hair uses source IDs, and Cascade keeps distinct ordinals per guide',()=>{
  const imported={fibers:true,links:new Uint16Array(20000)}
  assert.equal(fiberKey(imported,10000,132),fiberKey(imported,20000,264))
  const cascade={cut:'cascade',src:new Float32Array(480*stride)}
  for(const count of [1000,8000,20000]){
    const keys=new Set(Array.from({length:count},(_,i)=>fiberKey(cascade,count,i)))
    assert.equal(keys.size,count)
    assert.equal(fiberKey(cascade,count,Math.ceil(123*count/480)),123)
  }
})
test('short hair follows the shortened range of its guide during contact tests',()=>{
  const s=settings(),p=projection(line(10))
  commitTrim(s,[[0,4.5]])
  trimFibers(base,p.fibers,s)
  const motion=new Float32Array(N*4)
  for(let j=0;j<N;j++)motion[j*4]=j
  for(let j=0;j<N;j++)p.points[j*3+1]=1.3
  let max=0
  followerContacts(p.fibers,motion,{project(a,i){max=Math.max(max,a[i]);return false}})
  assert.equal(max,14.5)
})
test('archive validation rejects invalid Scissors entries',()=>{
  for(const cuts of [null,[],[0],[-1,4],[0,0],[0,23],[0,NaN],[0,Infinity],[.2,1],[20000,1],[3,1,3,2]]){
    assert.throws(()=>validateGroom({...settings(),edits:[{op:'Scissors',cuts}]},false))
  }
})
