import assert from 'node:assert/strict'
import test from 'node:test'
import {N} from '../../src/hair-studio/curves.js'
import {bakeOptics,neutralSheen} from '../../src/hair-studio/locks/optics.js'
import {bakeSheen} from '../../src/hair-studio/locks/optics-sheen.js'

function bundle(angles,spacing=.002){
  const count=N*angles.length,field=()=>new Float32Array(3*count)
  const centers=field(),tangents=field(),normals=field(),binormals=field()
  const groups=angles.map((_,i)=>[i])
  const visibility=new Uint8Array(count*4)
  for(const [lock,angle] of angles.entries()){
    const x=Math.sin(angle),y=-Math.cos(angle)
    for(let j=0;j<N;j++){
      const k=lock*N+j,p=(j-12)*.003
      centers.set([x*p,1.65+y*p,lock*spacing],3*k)
      tangents.set([x,y,0],3*k)
      normals.set([-y,x,0],3*k)
      binormals.set([0,0,1],3*k)
      visibility.fill(lock?255:0,k*4,k*4+4)
    }
  }
  return {groups,visibility,frames:{centers,tangents,normals,binormals,radii:new Float32Array(2*count)}}
}
const station=(map,lock=0)=>Array.from(map.subarray((lock*N+12)*4,(lock*N+13)*4))

test('nearby flows converge while the signed lock-local coordinates follow a changed basis',()=>{
  const {groups,frames,visibility}=bundle([-.17,.17])
  const map=bakeSheen(groups,frames,visibility)
  const [r,g,b,a]=station(map),next=station(map,1)
  assert.ok(r>155&&r<180)
  assert.ok(next[0]<101&&next[0]>76)
  assert.equal(g,128)
  assert.ok(b>225&&b<255)
  assert.ok(a>90&&a<160)
  const rotated={...frames,normals:frames.binormals,binormals:frames.normals.map(v=>-v)}
  // A quarter turn of the transverse axes changes the encoding but
  // leaves the decoded highlight direction and light transport unchanged.
  const [rx,ry,coherence,ambient]=station(bakeSheen(groups,rotated,visibility))
  assert.equal(rx,g)
  assert.equal(ry,256-r)
  assert.equal(coherence,b)
  assert.equal(ambient,a)
})

test('crossings and antiparallel flows retain distinct ideal directions',()=>{
  for(const angle of [Math.PI/2,Math.PI]){
    const {groups,frames,visibility}=bundle([0,angle],0)
    const map=bakeSheen(groups,frames,visibility)
    for(const lock of [0,1]){
      const [r,g,b]=station(map,lock)
      assert.equal(r,128)
      assert.equal(g,128)
      if(angle===Math.PI/2)assert.ok(b>90&&b<160)
      else assert.equal(b,255)
    }
  }
})

test('separate locks retain their own exposure and the map survives trimmed coincident knots',()=>{
  const {groups,frames,visibility}=bundle([-.2,.2],.09)
  const map=bakeSheen(groups,frames,visibility)
  assert.deepEqual(station(map,0),[128,128,255,0])
  assert.deepEqual(station(map,1),[128,128,255,255])
  frames.centers.fill(0)
  const result=bakeOptics({out:frames.centers},{groups},frames)
  assert.equal(result.sheen.length,groups.length*N*4)
  assert.ok(result.sheen.every((v,k)=>k%4!==3||v===255))
  assert.deepEqual(station(neutralSheen(1)),[128,128,235,128])
  assert.deepEqual(neutralSheen(0),new Uint8Array())
})
