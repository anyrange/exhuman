import {test} from 'node:test'
import assert from 'node:assert/strict'
import {rig} from '../../scripts/qa/shape.mjs'
import {N,settings} from '../../src/hair-studio/curves.js'
import {previewHair} from '../../src/hair-studio/preview.js'
import {scalpField} from '../../src/hair-studio/scalp-field.js'

const body=await rig(),head={anchor:body.anchor}
test('fitted scalp expels a submerged point and leaves clear strands alone',()=>{
  const field=scalpField(body,head)
  const point=new Float32Array([.04,1.63,.01,.19,1.61,.01])
  const clear=point.slice(3)
  field.project(point,0)
  field.project(point,3)
  assert.ok(point[0]>.06)
  assert.deepEqual(point.slice(3),clear)
  const once=point.slice()
  field.project(point,0)
  assert.ok(point.every((x,i)=>Math.abs(x-once[i])<1e-6))
})

test('pure lateral travel moves the tips relative to fixed roots, even without wind or rotation',()=>{
  const generate=()=>previewHair(body,head,{settings:settings('waves'),scale:1},10)
  const hair=generate(),idle=generate(),frame={positions:body.anchor.slice(),head}
  for(let i=0;i<4;i++){idle(frame,i*.1);hair(frame,i*.1)}
  const still=idle(frame,.4)
  for(let i=0;i<frame.positions.length;i+=3)frame.positions[i]+=.01
  const moved=hair(frame,.4)
  let total=0
  for(let i=0;i<moved.length;i+=4*N){
    assert.deepEqual(moved.subarray(i,i+3),new Float32Array(3))
    const tip=i+4*(N-1)
    total+=Math.abs(moved[tip]-still[tip])
  }
  assert.ok(total/(moved.length/(4*N))>.001)
})
