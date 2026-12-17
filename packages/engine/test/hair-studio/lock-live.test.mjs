import test from 'node:test'
import assert from 'node:assert/strict'
import {Matrix4} from 'three'
import {createLiveLocks} from '../../src/hair-studio/locks/live.js'

function live(contact){
  const frames={centers:new Float32Array(72),tangents:new Float32Array(72),normals:new Float32Array(72),
    binormals:new Float32Array(72),radii:new Float32Array(48),holds:new Float32Array(1),kinds:['straight']}
  for(let i=0;i<24;i++){
    frames.centers.set([0,1.60-.01*i,.06],3*i)
    frames.tangents[3*i+1]=-1
    frames.normals[3*i]=frames.binormals[3*i+2]=1
  }
  return createLiveLocks({frames,parent:new Uint16Array(1),parentCount:1},{},{contact})
}
const tip=23*4
const pose=(x=0,yaw=0)=>new Matrix4().makeTranslation(x,1.61,.01)
  .multiply(new Matrix4().makeRotationY(yaw)).multiply(new Matrix4().makeTranslation(0,-1.61,-.01))

test('a constant head trajectory drives the same fixed ticks at 24, 60 and 120 Hz',()=>{
  function run(fps){
    const {solver,update}=live()
    for(let i=0;i<=fps;i++)assert.equal(update(pose(.2*i/fps,.45*i/fps),12+i/fps),solver.delta)
    assert.equal(solver.stats.steps,61)
    assert.ok(solver.delta[tip]<-.003)
    assert.ok(Math.abs(solver.delta[tip+3])>.001)
    return solver.delta
  }
  const reference=run(60)
  for(const fps of [24,120]){
    const sample=run(fps)
    assert.ok(sample.every((v,i)=>Math.abs(v-reference[i])<.00001))
  }
})

test('gravity follows head tilt and jitter does not wake settled locks',()=>{
  const {solver,update}=live()
  for(let i=0;i<90;i++)update(pose(.00002*Math.cos(i),.0001*Math.sin(i)),i/60)
  assert.equal(solver.stats.sleeping,1)
  const tilt=new Matrix4().makeRotationZ(Math.PI/2)
  for(let i=90;i<115;i++)update(tilt,i/60)
  assert.ok(solver.delta[tip]<-.01)
  assert.equal(solver.delta[0],0)
})

test('a seek or cut seeds a clean pose, duplicate ticks and stalls bound the work',()=>{
  const {solver,update,reset}=live()
  const first=update(pose(),0).slice()
  update(pose(),0)
  assert.equal(solver.stats.steps,1)
  update(pose(.025),.15)
  assert.equal(solver.stats.steps,5)
  assert.ok(solver.delta[tip]<0)
  for(const [x,t] of [[.025,.1],[1,.12],[2,9]]){
    assert.deepEqual(update(pose(x),t),first)
    assert.equal(solver.stats.steps,1)
  }
  update(pose(2.01),9.02)
  reset()
  assert.equal(solver.stats.steps,0)
  assert.deepEqual(update(pose(2.01),9.03),first)
})

test('a moving contact supplied between ticks persists until replaced or removed',()=>{
  const field={gap:(x,y,z)=>z-.065,project(p,i,r){p[i+2]=Math.max(p[i+2],.065+r)}}
  const {solver,update}=live()
  for(let i=0;i<50;i++)update(pose(),i/60)
  assert.equal(solver.stats.sleeping,1)
  update(pose(),49.5/60,field)
  assert.equal(solver.stats.steps,50)
  for(let i=50;i<80;i++)update(pose(),i/60)
  assert.ok(solver.delta[tip+2]>.01)
  update(pose(),80/60,null)
  for(let i=81;i<210;i++)update(pose(),i/60)
  assert.ok(Math.abs(solver.delta[tip+2])<.001)
})
