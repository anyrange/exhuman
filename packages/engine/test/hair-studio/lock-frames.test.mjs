import test from 'node:test'
import assert from 'node:assert/strict'
import {Vector3} from 'three'
import {N,stride,preset} from '../../src/hair-studio/curves.js'
import {buildFrames,transportFrames,localOffset,worldPoint} from '../../src/hair-studio/locks/frames.js'

function fixture(count,fn,cut='custom'){
  const out=new Float32Array(count*stride)
  for(let i=0;i<count;i++)for(let j=0;j<N;j++)out.set(fn(i,j/(N-1),j),i*stride+j*3)
  const input={out,cut,ids:new Uint16Array(count),keys:Uint32Array.from({length:count},(_,i)=>i),
    holds:Float32Array.of(.42),zones:Uint8Array.of(2)}
  const clusters={groups:[Array.from(input.keys)],representatives:Uint16Array.of(0)}
  return {input,frame:buildFrames(input,clusters)}
}

function near(actual,expected,epsilon=1e-6){
  assert.ok(Math.abs(actual-expected)<epsilon,actual+' differs from '+expected)
}

function axes(frame,k){
  return [frame.tangents,frame.normals,frame.binormals].map(a=>new Vector3().fromArray(a,k*3))
}

function basis(frame){
  for(let i=0;i<frame.centers.length/3;i++){
    const [t,n,b]=axes(frame,i)
    for(const v of [t,n,b])near(v.length(),1)
    near(t.dot(n),0)
    near(t.cross(n).distanceTo(b),0)
  }
}

test('each local offset reproduces its finished fiber and lies within the measured cross-section',()=>{
  const {input,frame}=fixture(25,(i,t)=>[i===24?.026:.005*Math.sin(i),1.68-.24*t*t+.001*Math.sin(i),.113+.02*t*t+.0007*Math.sin(i/2)])
  basis(frame)
  assert.deepEqual(frame.centers,input.out.slice(0,stride))
  assert.equal(frame.kinds[0],'straight')
  near(frame.holds[0],.42)
  assert.equal(frame.zones[0],2)
  near(frame.lengths[0],Math.hypot(.24,.02))
  assert.ok(frame.coreRadii[0]<frame.radii[0]*.3)
  for(let j=0;j<N;j++){
    near(frame.u[j],(j/(N-1))**2)
    assert.ok(frame.binormals[3*j+2]>.96)
    for(let m=0;m<25;m++){
      const k=m*stride+j*3,q=localOffset(frame,j,input.out,k)
      assert.ok(Math.abs(q[0])<=frame.radii[2*j])
      assert.ok(Math.abs(q[1])<=frame.radii[2*j+1])
      worldPoint(frame,j,q,0,q)
      for(let d=0;d<3;d++)near(q[d],input.out[k+d],1e-7)
    }
  }
})

test('a sideways 90 degree bend preserves the lock width, arc UVs and distinct edge paths',()=>{
  const {frame}=fixture(3,(i,t)=>[[0,-.005,.005][i],1.7-.15*t,.12])
  const u=frame.u.slice(),p=frame.centers.slice(),radius=.15/(Math.PI/2)
  for(let j=0;j<N;j++){
    const angle=Math.PI*.5*j/(N-1)
    p[j*3]=radius*(1-Math.cos(angle))
    p[j*3+1]=1.7-radius*Math.sin(angle)
  }
  const moving=transportFrames(frame,p)
  basis(moving)
  const lengths=[0,0],last=[]
  for(let j=0;j<N;j++){
    const pair=[-.005,.005].map(w=>new Vector3().fromArray(worldPoint(moving,j,[w,0,0])))
    near(pair[0].distanceTo(pair[1]),.01)
    if(j)for(let i=0;i<2;i++)lengths[i]+=pair[i].distanceTo(last[i])
    last.splice(0,2,...pair)
  }
  // Endpoint tangents lie on their neighboring chords.
  near(Math.abs(lengths[0]-lengths[1]),.01*Math.PI/2,.00075)
  assert.deepEqual(frame.u,u)
})

test('a rotating flat lock retains its fitted roll and accepts additive motion twist without drift',()=>{
  const {frame}=fixture(3,(i,t)=>{
    const roll=t*1.5,r=[0,.01,-.01][i]
    return [r*Math.cos(roll),1.68-.22*t,.12+r*Math.sin(roll)]
  })
  assert.ok(frame.twist.at(-1)>1.2)
  const p=frame.centers.slice()
  const target=transportFrames(frame,p,null),previous=target.normals
  basis(target)
  for(let i=0;i<p.length;i++)near(frame.normals[i],target.normals[i])
  const roll=new Float32Array(N).fill(Math.PI*.5)
  assert.equal(transportFrames(frame,p,target,roll),target)
  assert.equal(target.normals,previous)
  for(let j=0;j<N;j++)near(axes(frame,j)[2].dot(axes(target,j)[1]),1)
  transportFrames(frame,p,target)
  for(let i=0;i<p.length;i++)near(target.normals[i],frame.normals[i])
  assert.throws(()=>transportFrames(frame,p,frame))
  assert.throws(()=>transportFrames(frame,p.slice(3)))
})

test('flat, reversed and repeated samples always yield finite orthonormal frames',()=>{
  for(const fn of [()=>[0,1.61,.01],(_,t,j)=>[0,1.61+.01*Math.abs(Math.floor(j/2)-5),.01]]){
    const {frame}=fixture(1,fn)
    for(const array of Object.values(frame))if(ArrayBuffer.isView(array))assert.ok(array.every(Number.isFinite))
    basis(frame)
    near(frame.u[0],0);near(frame.u.at(-1),1)
    const p=frame.centers.slice()
    for(let j=0;j<N;j++)p[3*j+1]=1.61+j*.01
    basis(transportFrames(frame,p))
  }
})

test('ringlets retain phase and handedness while their axis filters the microgeometry',()=>{
  for(const sign of [-1,1]){
    const {input,frame}=fixture(1,(_,t)=>[.012*Math.cos(8*Math.PI*t),1.67-.18*t,.11+sign*.012*Math.sin(8*Math.PI*t)])
    assert.equal(frame.kinds[0],'curl')
    assert.deepEqual(frame.centers,input.out)
    assert.ok(Math.abs(frame.axes[30])<.005)
    assert.deepEqual(frame.axes.slice(-3),frame.centers.slice(-3))
    const moving=transportFrames(frame,frame.centers.slice())
    basis(moving)
    for(let i=0;i<stride;i++)near(frame.normals[i],moving.normals[i])
  }
})

test('braid and ponytail axes stay fixed through the tie and a short path uses the measured length',()=>{
  for(const cut of ['tail','braid']){
    const points=preset(cut).src
    const {frame}=fixture(1,(_,t,j)=>points.subarray(3*j,3*j+3),cut)
    assert.equal(frame.kinds[0],cut)
    const knot=frame.tie[0]
    assert.ok(knot>4&&knot<14)
    const k=3*(knot+1)
    assert.deepEqual(frame.axes.slice(0,k),frame.centers.slice(0,k))
    assert.deepEqual(frame.centers,points.slice(0,stride))
  }
  const {frame}=fixture(1,(_,t)=>[0,1.7-.028*t,.104])
  assert.equal(frame.kinds[0],'short')
  near(frame.lengths[0],.028)
})

test('motion is independent for adjacent locks, including a zero length path near a wave',()=>{
  const {input}=fixture(2,(i,t)=>i?[.012*Math.sin(t*13),1.65-.22*t,.1]:[0,1.65,.1])
  const clusters={groups:[[0],[1]],representatives:Uint16Array.of(0,1)}
  const rest=buildFrames(input,clusters)
  assert.deepEqual(rest.kinds,['short','wave'])
  const moving=rest.centers.slice()
  for(let j=0;j<N;j++)moving[3*j]=j*.001
  const transformed=transportFrames(rest,moving)
  basis(transformed)
  for(let i=stride;i<stride*2;i++)near(transformed.normals[i],rest.normals[i])
  assert.throws(()=>transportFrames(rest,moving,{...rest}))
  assert.throws(()=>transportFrames(rest,moving,null,new Float32Array(2*N).fill(NaN)))
  moving[0]=Infinity
  assert.throws(()=>transportFrames(rest,moving))
  input.out[1]=NaN
  assert.throws(()=>buildFrames(input,clusters))
})
