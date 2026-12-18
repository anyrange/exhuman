import assert from 'node:assert/strict'
import test from 'node:test'
import {Group} from 'three'
import {facialHair, follicles} from '../../src/portrait/follicles.ts'

// Synthetic patch under the jaw, with a second triangle at the ear.
const anchor=Float32Array.of(.04,1.52,.065, .05,1.52,.065, .04,1.53,.065,
  .066,1.54,.023, .069,1.54,.024, .066,1.55,.023)
const data={anchor,triangles:[0,1,2,3,4,5]}
const options={stubble:100,stubbleColor:'#211309'}

test('follicles are deterministic and skip the ear',()=>{
  const roots=follicles(data)
  assert.ok(roots.length>10)
  assert.deepEqual(roots,follicles(data))
  for(const {x,v,w} of roots) {
    assert.equal(x,0)
    assert.ok(v>=0 && w>=0 && v+w<=1)
  }
})

test('stubble follows deformed skin, respects zones and leaves no stale hair after thinning',()=>{
  const group=new Group(),update=facialHair(data,group)
  const [hair]=group.children
  update(anchor,{})
  assert.equal(hair.visible,false)
  update(anchor,options)
  assert.equal(hair.visible,true)
  const positions=()=>hair.geometry.attributes.position.array
  const before=positions().slice()
  update(anchor.map((x,i)=>i%3===1?x+.01:x),options)
  for(let i=0;i<before.length;i++) assert.ok(Math.abs(positions()[i]-before[i]-(i%3===1?.01:0))<1e-6)
  update(anchor,{...options,stubble:50})
  assert.ok(positions().length>0 && positions().length<before.length)
  update(anchor,{...options,stubbleJaw:0,stubbleNeck:0})
  assert.equal(hair.visible,false)
  update(anchor,options)
  assert.deepEqual(positions(),before)
})
