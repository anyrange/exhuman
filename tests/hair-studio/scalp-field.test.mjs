import test from 'node:test'
import assert from 'node:assert/strict'
import {N,stride} from '../../src/hair-studio/curves.js'
import {dt,simulate,shakeForce} from '../../src/hair-studio/dynamics.js'
import {fromScalp,scalpOrigin} from '../../src/hair-studio/scalp-field.js'

// A small synthetic head with a broad shoulder below the nape. Adjacent
// rays can meet the neck or the shoulder at very different distances.
const w=160,h=96
function fixture(){
  const data=new Uint8Array(w*h).fill(132)
  data.fill(210,0,19*w)
  return fromScalp(data)
}
const point=(x,y,z)=>[x,y+scalpOrigin[1],z+scalpOrigin[2]]
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-6,`${a} differs from ${b}`)

test('a grazing shoulder ray cannot pull submerged nape hair down the neck',()=>{
  const field=fixture()
  for(const sign of [-1,1]){
    const p=point(sign*.038,-.095,-.018),before=p.slice()
    field.project(p,0)
    const r=Math.hypot(p[0],p[2]-scalpOrigin[2])
    assert.ok(r>.062&&r<.07)
    near(p[1],before[1])
    near(p[0]*(before[2]-scalpOrigin[2]),before[0]*(p[2]-scalpOrigin[2]))
    const once=p.slice()
    field.project(p,0)
    for(let i=0;i<3;i++)near(p[i],once[i])
  }
})

test('the neck projection preserves strand order and releases smoothly onto the shoulder',()=>{
  const field=fixture()
  let prev
  for(let mm=68;mm<=137;mm++){
    const p=point(.05,-mm*.001,-.02)
    field.project(p,0)
    if(prev){
      assert.ok(prev[1]>p[1])
      assert.ok(Math.hypot(p[0]-prev[0],p[2]-prev[2])<.002)
    }
    prev=p
  }
  assert.deepEqual(prev,point(.05,-.137,-.02))
})

test('forehead, chin and crown retain radial clearance, with no change to points outside the head',()=>{
  const field=fixture()
  for(const [x,y,z] of [[.01,.035,.072],[0,-.079,.061],[0,.07,0]]){
    const p=point(x,y,z),scale=(.2*132/255+.003)/Math.hypot(x,y,z)
    field.project(p,0,.003)
    const expected=point(x*scale,y*scale,z*scale)
    for(let i=0;i<3;i++)near(p[i],expected[i])
  }
  for(const p of [point(.11,-.08,-.02),point(0,-.14,-.02),point(0,0,0)]){
    const before=p.slice()
    field.project(p,0)
    assert.deepEqual(p,before)
  }
})

test('float32 rounding at a pole cannot switch to the opposite side of the head',()=>{
  const field=fixture()
  field.data.fill(118,(h-1)*w+w/4,(h-1)*w+3*w/4)
  const a=point(0,.08,0),b=Float32Array.from(a)
  field.project(a,0)
  field.project(b,0)
  for(let i=0;i<3;i++)near(a[i],b[i])
})

test('Shake keeps a clear guide attached without a shoulder impulse or residual jitter',()=>{
  const out=new Float32Array(stride),holds=Float32Array.of(.65)
  for(let j=0;j<N;j++)out.set([.106-.037*j/(N-1),1.675-.011*j,-.01],3*j)
  const solver=simulate({out,holds},{stiffness:96,damping:34,wind:0},[],fixture())
  const {p}=solver
  solver.step(0)
  assert.ok(p.every((v,i)=>Math.abs(v-out[i])<.001))
  const prev=p.slice()
  let travel=0
  for(let i=1;i<Math.round(3.6/dt);i++){
    prev.set(p)
    solver.step(i*dt,shakeForce(i*dt))
    assert.equal(p[0],out[0])
    travel=Math.max(travel,Math.abs(p[stride-3]-out[stride-3]))
  }
  assert.ok(travel>.02)
  assert.ok(p.every((v,i)=>Math.abs(v-prev[i])<.0001))
})
