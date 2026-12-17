import test from 'node:test'
import assert from 'node:assert/strict'
import {createLockSolver,lockDt,smoothLockSeam} from '../../src/hair-studio/locks/motion.js'
import {followCurlAxes,maxFan,packFan} from '../../src/hair-studio/locks/friction.js'

const N=24,zero={x:0,y:0,z:0},tip=N*3-3
// X crosses the fiber. Y follows it. The surface normal is +Z. The
// supports can move in either tangent direction without changing any gap.
function testRig(kinds=['straight'],space=0){
  const count=kinds.length*N,centers=new Float32Array(count*3)
  const tangents=new Float32Array(centers.length)
  const normals=new Float32Array(centers.length),binormals=normals.slice()
  const coreRadii=new Float32Array(count*2)
  for(let i=0;i<count;i++){
    centers.set([.04*Math.floor(i/N),1.43-.012*(i%N),.068+space],3*i)
    tangents[i*3+1]=-1
    normals[i*3]=binormals[i*3+2]=1
    coreRadii.set([.008,.001],2*i)
  }
  const parent=Uint16Array.from(kinds,(_,i)=>i)
  const frames={centers,axes:centers.slice(),tangents,normals,binormals,coreRadii,
    holds:new Float32Array(kinds.length),kinds}
  return {frames,parent,parentCount:kinds.length}
}
function table(friction=100,kinds,space){
  const rig=testRig(kinds,space)
  let x=0,y=0,source=2
  const field={
    moving:true,unchanged:true,
    gap:(x,y,z)=>z-.06,
    project(p,k,m){p[k+2]=Math.max(p[k+2],.06+m)},
    motion(u,v,w,out){out[0]=x;out[1]=y;out[2]=0;return source}
  }
  const solver=createLockSolver(rig,{stiffness:15,damping:22,friction},{contact:field})
  const step=(n=1)=>{
    for(let i=0;i<n;i++)solver.step(solver.stats.steps*lockDt,0,[0,0,0],zero)
  }
  function shift(dx,dy=0,n=1,material=2){
    x=dx;y=dy;source=material
    solver.setContact(field,n)
    step(n)
  }
  return {rig,solver,field,shift,step}
}
function segment(p,k){return Math.hypot(p[k]-p[k-3],p[k+1]-p[k-2],p[k+2]-p[k-1])}

test('sideways drag bends a lock and draws its tip in without pulling the pins or stretching its spine',()=>{
  const {rig,solver,shift}=table()
  const {centers}=rig.frames
  const p=solver.positions
  for(let f=0;f<20;f++){
    shift(-.0035)
    for(let i=3;i<=tip;i+=3){
      assert.ok(Math.abs(segment(p,i)-segment(centers,i))<2e-6)
      assert.ok(p[i+2]>.06799)
    }
  }
  assert.deepEqual(p.subarray(0,6),centers.subarray(0,6))
  assert.ok(p[tip]<-.02&&p[tip+1]>centers[tip+1]+.0005)
  assert.ok(p[3*4]>p[tip])
  assert.equal(solver.fan[1],0)
  assert.ok(Math.max(...solver.fan)>.1&&Math.max(...solver.fan)<=maxFan)
  assert.equal(solver.stats.sliding>0,true)
})

test('the same motion with grip off, no contact or no material history adds no tangential impulse',()=>{
  for(const example of [table(0),table(100,undefined,.018),table()]){
    const {solver,rig,shift}=example
    for(let i=0;i<8;i++)shift(.004,0,2,0)
    assert.deepEqual(solver.positions,rig.frames.centers)
    assert.ok(!solver.fan.some(Boolean))
  }
  for(const {rig,solver,shift} of [table(0),table(100,undefined,.018)]){
    shift(.013,0,5)
    assert.deepEqual(solver.positions,rig.frames.centers)
    assert.ok(!solver.fan.some(Boolean))
  }
})

test('relative travel is divided across substeps once and resets on a seek',()=>{
  const a=table(),b=table()
  a.shift(.002,0,4)
  for(let i=0;i<4;i++)b.shift(.0005)
  assert.deepEqual(a.solver.positions,b.solver.positions)
  assert.deepEqual(a.solver.fan,b.solver.fan)
  assert.ok(a.solver.stats.gripping>0)
  a.step(3);b.shift(0,0,3)
  assert.deepEqual(a.solver.positions,b.solver.positions)
  const c=table()
  c.shift(.18,0,0)
  c.step()
  assert.deepEqual(c.solver.positions,c.rig.frames.centers)
})

test('sleeping contact wakes on tangential motion alone and releases after separation',()=>{
  const {solver,shift,step}=table()
  step(20)
  assert.equal(solver.stats.sleeping,1)
  shift(.001)
  assert.ok(solver.stats.active&&solver.positions[tip]>.0008)
  assert.ok(solver.fan[N-1]>0)
  solver.setContact(null);step(240)
  assert.ok(!solver.fan.some(Boolean))
  assert.ok(Math.abs(solver.positions[tip])<.001)
  assert.equal(solver.stats.sleeping,1)
})

test('straight hair fans more than a wave or ringlet, while the braid holds its weave',()=>{
  const {solver,shift}=table(100,['straight','wave','curl','braid'])
  for(let i=0;i<8;i++)shift(.003)
  const bytes=packFan(solver.fan)
  assert.equal(bytes.length,4*N)
  assert.ok(bytes[N-1]>bytes[2*N-1]&&bytes[2*N-1]>bytes[3*N-1]&&bytes[3*N-1]>0)
  assert.equal(bytes[4*N-1],0)
  assert.ok(solver.positions[3*3*N+tip]>.12)
  assert.deepEqual(packFan([-1,0,maxFan,3]),Uint8Array.of(0,0,255,255))
  const along=table()
  along.shift(0,.003)
  assert.ok(!along.solver.fan.some(Boolean))
})

test('a loop closes a width jump without wrapping the byte range or flattening the entire cut',()=>{
  const keys=[255,253,141,3,0].map(value=>({motion:new Float32Array(4*N),fan:new Uint8Array(N).fill(value)}))
  smoothLockSeam(keys)
  assert.equal(keys[0].fan[0],255)
  assert.equal(keys[4].fan[0],0)
  assert.equal(keys[2].fan[2],141)
  assert.ok(keys[0].fan[2]<200&&keys[4].fan[2]>50)
  assert.ok(keys[0].fan[2]>keys[4].fan[2])
  assert.ok(keys[1].fan[2]>keys[0].fan[2]&&keys[3].fan[2]<keys[4].fan[2])
})

test('a saved substep restores tension, slip state, spread and remaining surface displacement',()=>{
  const {solver,field,step,shift}=table()
  shift(-.004)
  solver.setContact(field,3);step(1)
  const saved=solver.snapshot()
  step(2)
  const end=solver.snapshot(),delta=solver.delta.slice()
  solver.restore(saved)
  step(2)
  assert.deepEqual(solver.delta,delta)
  assert.deepEqual(solver.snapshot(),end)
})

test('one loaded edge can drag a wide lock even when the center is in the air',()=>{
  const rig=testRig(),samples=[]
  const surface=x=>x>.003 ? .065 : .053
  const sleeve={
    moving:true,gap:(x,y,z)=>z-surface(x),
    project(p,k,m){p[k+2]=Math.max(p[k+2],surface(p[k])+m)},
    motion(x,y,z,v){
      samples.push(x)
      if(x<=.003)return 0
      v[0]=.0008;v[1]=v[2]=0
      return 2
    }
  }
  const s=createLockSolver(rig,{friction:100})
  s.setContact(sleeve,1)
  s.step(0,0,[0,0,0],zero)
  assert.ok(samples.length>0&&samples.every(x=>x>.003))
  assert.ok(s.positions[tip]>.0005)
  assert.ok(s.positions[tip+2]>=.06998)
  assert.ok(s.fan[N-1]>0)
})

test('a posed curl keeps its original helical chords and the uncurled neighbor is untouched',()=>{
  const {frames}=testRig(['curl','wave'])
  const {centers:c}=frames
  for(let j=0;j<N;j++){
    c[j*3]+=.014*Math.sin(.75*j)
    c[j*3+2]+=.014*Math.cos(.75*j)
  }
  const original=c.slice(),posed=c.slice()
  for(let j=1;j<2*N;j++)posed[j*3]+=.00015*j*j
  const wave=posed.slice(N*3)
  followCurlAxes(frames,posed)
  assert.deepEqual(c,original)
  assert.deepEqual(posed.subarray(N*3),wave)
  assert.deepEqual(posed.subarray(0,3),c.subarray(0,3))
  assert.ok(posed[tip]>c[tip]+.025)
  for(let k=3;k<=tip;k+=3)assert.ok(Math.abs(segment(posed,k)-segment(c,k))<1e-6)
})
