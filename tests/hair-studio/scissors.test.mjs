import test from 'node:test'
import assert from 'node:assert/strict'
import {N,stride,settings,style,validateGroom} from '../../src/hair-studio/curves.js'
import {trimFibers,fiberKey,commitTrim} from '../../src/hair-studio/trim.js'
import {crossings} from '../../src/hair-studio/scissors.js'
import {followerContacts} from '../../src/hair-studio/follower-contact.js'

const base={src:new Float32Array(stride)}
const line=(x,depth=1)=>Float32Array.from({length:stride},(_,i)=>[x,Math.floor(i/3)*2,depth][i%3])
function projection(...locks){
  const points=Float32Array.of(...locks.flatMap(p=>[...p]))
  return {base,points,depth:()=>Infinity,zones:[1],fibers:{out:points,ids:new Uint16Array(locks.length)}}
}
const cut=(data,y,zone)=>crossings(data,{x:0,y},{x:100,y},zone)
test('only crossed fibers on the visible side are cut, even with shared guides',()=>{
  const p=projection(line(11),line(11,1.1),line(55,1.12),line(66,1.16),line(-2))
  p.depth=x=>x<60?1.14:1
  const hits=cut(p,15)
  assert.deepEqual([...hits.keys()],[0,2])
  assert.equal(hits.get(0).t,7.5)
  assert.equal(cut(p,15,2).size,0)
  assert.equal(cut(p,0).size,0)
  assert.equal(cut(p,46).size,0)
  assert.equal(crossings(p,{x:11,y:3},{x:11,y:3}).size,0)
  assert.deepEqual([...crossings(p,{x:100,y:15},{x:0,y:15}).keys()],[0,2])
})
test('perspective uses the actual intersection on the 3D segment and the nearest crossing to the root',()=>{
  const p=projection(line(20))
  p.perspective=true
  p.points[5]=2
  // The returning arc crosses the blade at a different screen position.
  p.points[6]=34;p.points[7]=0
  assert.equal(cut(p,1).get(0).t,1/3)
})
test('trim preserves the root, shape, unselected fibers and source data through repeated cuts',()=>{
  const s=settings(),p=projection(line(10),line(22)),orig=p.points.slice()
  commitTrim(s,[[0,7.5]])
  validateGroom(s,false)
  trimFibers(base,p.fibers,s)
  assert.equal(p.points[stride-2],15)
  assert.equal(p.fibers.times[N-1],7.5)
  assert.deepEqual(p.points.slice(0,3),orig.slice(0,3))
  for(let i=1;i<=7;i++)assert.ok(p.fibers.times.slice(0,N).includes(i))
  assert.deepEqual(p.points.slice(stride),orig.slice(stride))
  const second=cut(p,7.5)
  assert.equal(second.get(0).t,3.75)
  commitTrim(s,[[0,3.75]])
  commitTrim(s,[[0,5]])
  assert.deepEqual(s.edits,[{op:'Scissors',cuts:[0,3.75]}])
  const reopened=JSON.parse(JSON.stringify(s))
  validateGroom(reopened,false)
  const b=projection(line(10),line(22))
  trimFibers(base,b.fibers,reopened)
  assert.equal(b.points[stride-2],7.5)
  assert.deepEqual(style(base,s,[0,0,0]),style(base,settings(),[0,0,0]))
  const uncut=projection(line(10),line(22))
  trimFibers(base,uncut.fibers,settings())
  assert.deepEqual(uncut.points,orig)
})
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
test('blade depth reaches deeper layers without bypassing the body',()=>{
  const p=projection(line(40),line(40,1.02),line(40,1.05))
  p.depth=()=>1.04
  const from={x:0,y:13},to={x:100,y:13}
  assert.deepEqual([...crossings(p,from,to,0,.005).keys()],[0])
  assert.deepEqual([...crossings(p,from,to,0,.08).keys()],[0,1])
})
