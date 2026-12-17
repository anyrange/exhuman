import test from 'node:test'
import assert from 'node:assert/strict'
import {BoxGeometry,Matrix4} from 'three'
import {createLockField} from '../../src/hair-studio/locks/field.js'
import {projectSpan,projectSupport,supportBytes,supportHeight,supportWidth} from '../../src/hair-studio/locks/support.js'

function box(x,y,z,w=.3,h=.25,d=.155){
  const g=new BoxGeometry(w,h,d).translate(x,y,z)
  return {positions:g.attributes.position.array,index:g.index.array}
}

test('a support key captures both moving garment depths independently at submillimetre precision',()=>{
  const update=createLockField()
  const z=.01344,d=.16524
  const field=update([box(0,1.3,z,.3,.3,d)])
  const bytes=field.support(),snapshot=bytes.slice()
  assert.equal(supportBytes,81*97*4)
  assert.equal(bytes.byteLength,supportBytes)
  const k=4*(40+55*supportWidth)
  const depth=i=>(bytes[i]*256+bytes[i+1]-32768)*(.006/64)-.222
  assert.ok(Math.abs(depth(k)-(z-d/2))<.00005)
  assert.ok(Math.abs(depth(k+2)-(z+d/2))<.00005)
  const empty=update([]).support()
  assert.deepEqual(bytes,snapshot)
  const target=new Uint8Array(supportBytes+7).fill(8)
  update([]).support(target,3)
  assert.deepEqual(target.subarray(3,3+supportBytes),empty)
  assert.equal(target[2],8)
  assert.equal(target.at(-4),8)
  assert.equal(supportHeight*supportWidth*4,empty.length)
  assert.throws(()=>field.support(new Uint8Array(5)))
})

test('an isolated sweater ridge extends into adjacent cells and tapers towards the corner',()=>{
  const update=createLockField()
  const bytes=update([box(.0002,1.4402,.045,.0003,.0003,.04)]).support()
  const front=(x,y)=>{
    const i=(x+y*supportWidth)*4+2
    return (bytes[i]*256+bytes[i+1]-32768)*(.006/64)-.222
  }
  const center=front(40,80),side=front(41,80),diagonal=front(41,81)
  assert.ok(Math.abs(center-.065)<.00005)
  assert.ok(center>side&&side>diagonal&&diagonal>.06)
  assert.ok(front(42,80)<0)
})

test('followers project out of both garment sides and ignore empty columns, roots above the field and distant points',()=>{
  const update=createLockField(),layer=box(0,1.32,0)
  const support=update([layer],new Matrix4().makeTranslation(0,0,.012)).support()
  const empty=update([]).support()
  for(const side of [-1,1]){
    for(const gap of [-.06,-.012,.0001]){
      const p=Float32Array.of(100,0,1.32,.012+side*(.0775+gap),100)
      assert.ok(projectSupport(p,1,support))
      const projected=side*(p[3]-.012)-.0775
      assert.ok(projected>.002&&projected<.008,projected.toString())
      assert.equal(p[0],100)
      assert.equal(p[4],100)
    }
  }
  for(const [data,x,y,z] of [[support,0,1.6,0],[support,.21,1.32,0],
    [support,0,1.32,.16],[empty,0,1.32,0]]){
    const p=Float32Array.of(x,y,z),before=p.slice()
    assert.equal(projectSupport(p,0,data),false)
    assert.deepEqual(p,before)
  }
})

test('interpolating support follows a sliding panel at both endpoints and between keys',()=>{
  const update=createLockField()
  const a=update([box(0,1.3,0)]).support()
  const b=update([box(0,1.3,.018)]).support()
  for(const t of [0,.1,1/3,.5,2/3,.9,1]){
    const p=Float32Array.of(0,1.3,.070)
    projectSupport(p,0,a,b,t)
    const q=Float32Array.of(0,1.3,.070)
    projectSupport(q,0,b,a,1-t)
    assert.ok(Math.abs(p[2]-q[2])<1e-6)
    const gap=p[2]-(.0775+.018*t)
    assert.ok(gap>.002&&gap<.007,'clearance at '+t+' is '+gap)
  }
})

test('a long chord clears a thin sweater ridge without lifting either endpoint',()=>{
  const update=createLockField()
  const support=update([box(0,1.32,0,.004,.08,.124)]).support()
  const left=Float32Array.of(-.022,1.32,.058),right=Float32Array.of(.022,1.32,.058)
  const saved=[left.slice(),right.slice()],out=new Float32Array(3)
  assert.equal(projectSupport(left,0,support),false)
  assert.equal(projectSupport(right,0,support),false)
  assert.equal(projectSpan(out,left,right,support),1)
  // The original segment crosses both faces. Both new half-segments
  // should be past the front of the ridge at its outer edge.
  assert.ok(right[2]<.062)
  assert.ok(out[2]+(.002/.022)*(right[2]-out[2])>.062)
  assert.ok(out[2]<.066)
  assert.deepEqual([left,right],saved)
  assert.equal(projectSpan(out,left,right,update([]).support()),0)
  assert.deepEqual(out,right)
})

test('extra row opens continuously at the length threshold and preserves the tip on short spans',()=>{
  const support=createLockField()([box(0,1.32,0,.004,.08,.124)]).support()
  const a=Float32Array.of(-.013,1.32,.058),b=Float32Array.of(.013,1.32,.058)
  const out=new Float32Array(3)
  b[0]=.012999
  assert.equal(projectSpan(out,a,b,support),0)
  assert.deepEqual(out,b)
  let previous=0
  for(let i=1;i<=100;i++){
    b[0]=.013+i*.00001
    const weight=projectSpan(out,a,b,support)
    assert.ok(weight>=previous&&weight-previous<.02)
    assert.ok(out[2]-b[2]<=i*.00001*.55+1e-7)
    previous=weight
  }
  assert.equal(previous,1)
})
