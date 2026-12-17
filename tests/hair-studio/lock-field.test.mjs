import test from 'node:test'
import assert from 'node:assert/strict'
import {BoxGeometry,Matrix4} from 'three'
import {contactField} from '../../src/hair-studio/contact.js'
import {createLockField} from '../../src/hair-studio/locks/field.js'

function box(x,y,z,w,h,d){
  const shape=new BoxGeometry(w,h,d).translate(x,y,z)
  return {positions:shape.attributes.position.array,index:shape.index.array}
}

test('lock gaps and projections track dressed shoulders as both cloth and head move',()=>{
  const body=box(0,1.34,0,.45,.17,.14)
  body.anchor=body.positions.slice()
  const shoulder=box(-.1,1.36,0,.23,.15,.17)
  const seam=box(-.06,1.443,.047,.083,.017,.003)
  const update=createLockField(),surfaces=[body,shoulder,seam]
  let seed=742
  const rand=()=>((seed=Math.imul(1664525,seed)+1013904223>>>0)/4294967296)
  let previous
  for(const angle of [0,-.24,.32]){
    const inverse=new Matrix4().makeRotationY(angle)
    for(let i=1;i<seam.positions.length;i+=3)seam.positions[i]+=.005
    const fast=update(surfaces,inverse),ref=contactField(surfaces,inverse)
    assert.notEqual(fast,previous)
    previous=fast
    for(let i=0;i<5000;i++){
      const x=rand()*.51-.255,y=rand()*.21+1.33,z=rand()*.32-.16
      assert.ok(Math.abs(fast.gap(x,y,z)-ref.gap(x,y,z))<.00051)
      if(i>=200)continue
      const a=Float32Array.of(999,x,y,z,999),b=a.slice()
      assert.equal(fast.project(a,1,.008,.005),ref.project(b,1,.008,.005))
      for(let j=0;j<5;j++)assert.ok(Math.abs(a[j]-b[j])<.00051)
    }
  }
})

test('a narrow collar edge survives rasterization and disappears on removal',()=>{
  const update=createLockField()
  // No triangle covers this sample. Retaining individual cloth vertices
  // catches seams that fall between adjacent grid points.
  const seam=box(.061,1.453,.061,.0005,.0006,.018)
  const buried=update([seam]).gap(.06,1.452,.06)
  assert.equal(buried,contactField([seam]).gap(.06,1.452,.06))
  assert.ok(buried<.004)
  assert.equal(update([]).gap(.06,1.452,.06),.06)
  assert.equal(update([seam]).gap(.06,1.452,.06),buried)
})

test('head exclusion follows the rest anchor and ignores the current pose',()=>{
  const update=createLockField()
  const body=box(.03,1.4,0,.12,.1,.09)
  body.anchor=body.positions.slice()
  for(let i=1;i<body.anchor.length;i+=3)body.anchor[i]=1.6
  const field=update([body])
  assert.equal(field.gap(.03,1.4,0),.06)
  assert.ok(update([{...body,anchor:null}]).gap(.03,1.4,0)<0)
  const empty=update([])
  for(const p of [[0,1.7,0],[-.31,1.32,0],[.02,1,.44]]){
    assert.equal(empty.gap(...p),.06)
    assert.equal(empty.project(p,0),false)
  }
})

test('unchanged support survives buffer swaps but an in-place moving ridge invalidates nearby gaps',()=>{
  const update=createLockField(),seam=box(.04,1.42,.02,.06,.006,.04)
  const first=update([seam])
  assert.equal(first.unchanged,false)
  const y=1.468
  const before=first.gap(.04,y,.02)
  const same=update([{...seam,positions:seam.positions.slice()}])
  assert.notEqual(first,same)
  assert.equal(same.unchanged,true)
  assert.equal(same.gap(.04,y,.02),before)
  for(let i=1;i<seam.positions.length;i+=3)seam.positions[i]+=.012
  const moved=update([seam])
  assert.equal(moved.unchanged,false)
  assert.ok(moved.gap(.04,y,.02)<before-.005)
  assert.equal(moved.gap(.04,y,.02),contactField([seam]).gap(.04,y,.02))
})
