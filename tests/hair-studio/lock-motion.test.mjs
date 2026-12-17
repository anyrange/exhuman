import test from 'node:test'
import assert from 'node:assert/strict'
import {createLockSolver,lockDt,smoothLockSeam} from '../../src/hair-studio/locks/motion.js'

const N=24,zero={x:0,y:0,z:0}
function bundle(kinds=['straight','straight'],holds=[0,0]){
  const L=kinds.length,M=L*N
  const frames={centers:new Float32Array(M*3),tangents:new Float32Array(M*3),normals:new Float32Array(M*3),
    binormals:new Float32Array(M*3),radii:new Float32Array(M*2),holds:new Float32Array(holds),
    lengths:new Float32Array(L).fill(.23),kinds,tie:new Int8Array(L).fill(-1)}
  for(let i=0;i<M;i++){
    const lock=Math.floor(i/N)
    frames.centers.set([lock*.04,1.6-.01*(i%N),.06],3*i)
    frames.tangents[3*i+1]=-1
    frames.normals[3*i]=frames.binormals[3*i+2]=1
    frames.radii.set([.006,.001],2*i)
  }
  return {frames,parent:new Uint16Array(L),parentCount:1}
}
function wall(z,x=.03){
  return {gap:(a,y,b)=>Math.max(x-a,b-z),project(p,k,m){if(p[k]>=x&&p[k+2]<z+m)p[k+2]=z+m}}
}
function tick(s,n,a=[0,0,0],w=zero){
  for(let j=0;j<n;j++)s.step(s.stats.steps*lockDt,0,a,w)
}
test('one parent carries identical followers and stops until there is relative motion',()=>{
  const s=createLockSolver(bundle(),{})
  tick(s,2)
  assert.equal(s.stats.active,1)
  tick(s,16)
  assert.equal(s.stats.sleeping,2)
  tick(s,5,[9,0,0],{...zero,y:7})
  assert.equal(s.stats.active,1)
  const end=4*(N-1)
  assert.equal(s.delta[0],0)
  assert.equal(s.delta[N*4],0)
  assert.ok(s.delta[end]>.002)
  assert.ok(Math.abs(s.delta[end]-s.delta[end+N*4])<1e-6)
  assert.ok(Math.abs(s.delta[end+3])>.001)
  assert.equal(s.stats.split,0)
})
test('a moving collar wakes just the supported lock, promotes it and releases cleanly',()=>{
  const s=createLockSolver(bundle(),{}, {contact:wall(.01)})
  tick(s,20)
  s.setContact(wall(.05))
  tick(s,4)
  assert.equal(s.stats.sleeping,1)
  assert.equal(s.stats.split,0)
  s.setContact(wall(.061))
  tick(s,2)
  assert.equal(s.stats.split,1)
  assert.equal(s.delta[(N-1)*4+2],0)
  assert.ok(s.delta[(2*N-1)*4+2]>=.0059)
  s.setContact(wall(.01))
  tick(s,130)
  assert.ok(Math.abs(s.delta[(2*N-1)*4+2])<.001)
  assert.equal(s.stats.split,0)
  assert.equal(s.stats.sleeping,2)
})
test('edge and middle probes detect contacts that centers alone miss',()=>{
  const s=createLockSolver(bundle(['straight'],[0]),{}, {contact:wall(.06,.004)})
  tick(s,1)
  assert.ok(s.stats.rails>0)
  assert.ok(s.delta[(N-1)*4+2]>.0029)
  tick(s,2)
  assert.ok(s.delta[(N-1)*4+3]>0)
  const ridge={gap:(x,y,z)=>Math.abs(y-1.375)<.002?z-.062:.008,project(p,k,m){
    if(Math.abs(p[k+1]-1.375)<.002)p[k+2]=.062+m
  }}
  const r=createLockSolver(bundle(['straight'],[0]),{}, {contact:ridge})
  tick(r,1)
  assert.ok(r.stats.chords>0)
  assert.ok((r.positions.at(-1)+r.positions.at(-4))*.5>.0649)
})
test('pinned roots and tie points stay fixed. Snapshots preserve continued dynamics',()=>{
  const rig=bundle(['braid','braid'],[.2,1])
  rig.frames.tie[0]=12
  const cfg={wind:65,damping:13,stiffness:44}
  const s=createLockSolver(rig,cfg)
  tick(s,28,[5,-5,-1])
  const state=structuredClone(s.snapshot())
  const next=createLockSolver(rig,cfg)
  next.restore(state)
  assert.deepEqual(s.delta,next.delta)
  tick(next,8);tick(s,8)
  assert.deepEqual(s.delta,next.delta)
  assert.equal(s.stats.pinned,1)
  assert.deepEqual(s.positions.subarray(0,13*3),rig.frames.centers.subarray(0,13*3))
  assert.deepEqual(s.positions.subarray(N*3),rig.frames.centers.subarray(N*3))
  assert.ok(Math.abs(s.delta[(N-1)*4])>.001)
  assert.throws(()=>next.restore({}),/checkpoint/)
})
test('root, scalp and ear constraints never launch fibers after contact',()=>{
  const rig=bundle(['straight'],[0])
  const scalp={project(p,k){if(p[k+1]>1.565)p[k+2]=Math.max(.066,p[k+2])}}
  const s=createLockSolver(rig,{}, {scalp,colliders:[[0,1.54,.06,.01,.01,.01]]})
  tick(s,45)
  assert.ok(s.positions[3*3+2]>=.06599)
  assert.ok(Math.hypot(s.positions[18],s.positions[19]-1.54,s.positions[20]-.06)>.00999)
  assert.ok(s.delta.every(v=>Number.isFinite(v)&&Math.abs(v)<.025))
})

test('a ringlet preserves its helical offsets and axis lengths through a gust and sudden stop',()=>{
  const rig=bundle(['curl'],[.1])
  const {frames:f}=rig
  f.axes=f.centers.slice()
  for(let i=0;i<N;i++){
    f.centers[3*i]+=.009*Math.sin(i*.9)
    f.centers[3*i+2]+=.009*Math.cos(i*.9)
  }
  const s=createLockSolver(rig,{damping:10,stiffness:25})
  for(let i=0;i<90;i++){
    s.step(i/60,i<20?15:0,[0,-5,0],{x:0,y:i<35?30:0,z:0})
    const axis=(j,d)=>f.axes[3*j+d]+s.delta[4*j+d]
    for(let j=1;j<N;j++){
      const diff=d=>axis(j,d)-axis(j-1,d)
      const distance=Math.hypot(diff(0),diff(1),diff(2))
      assert.ok(Math.abs(distance-.01)<1e-6)
      const x=s.positions[3*j]-axis(j,0),z=s.positions[3*j+2]-axis(j,2)
      assert.ok(Math.abs(Math.hypot(x,z)-.009)<1e-6)
    }
  }
})

test('a boundary checkpoint recovers the same support and velocity during a continuing contact',()=>{
  const rig=bundle(),contact=wall(.064)
  const first=createLockSolver(rig,{}, {contact})
  tick(first,24,[2,-5,.1])
  const resumed=createLockSolver(rig,{}, {contact})
  resumed.restore(structuredClone(first.snapshot()))
  assert.deepEqual(first.delta,resumed.delta)
  for(const solver of [first,resumed]){
    tick(solver,12,[2,-5,.1])
    solver.setContact(wall(.069))
    tick(solver,18,[0,-5,0])
  }
  assert.deepEqual(first.delta,resumed.delta)
})

test('loop join reduces a discontinuity without welding moving keys or sliding roots',()=>{
  const keys=Array.from({length:10},(_,i)=>{
    const motion=new Float32Array(N*4)
    motion[0]=i*.001
    motion[4]=i<5?.005:-.005
    motion[5]=.002
    motion[7]=i<5?.02:-.02
    motion[8]=i<5?.001*i:.001*(i-10)
    return {motion}
  })
  const original=structuredClone(keys)
  smoothLockSeam(keys)
  const gap=keys[0].motion[4]-keys[9].motion[4]
  assert.ok(gap>0&&gap<.004)
  assert.ok(Math.abs(keys[0].motion[7]-keys[9].motion[7])<.02)
  for(let i=0;i<10;i++){
    const a=original[i].motion,b=keys[i].motion
    assert.equal(b[0],a[0]);assert.equal(b[5],a[5]);assert.equal(b[8],a[8])
    if(i>=2&&i<8)assert.deepEqual(a,b)
  }
})
