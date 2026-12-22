import test from 'node:test'
import assert from 'node:assert/strict'
import {data,head,rest} from '../support/measure.mjs'
import {folded} from '../../src/precision/solve/step.ts'

const both=(left,right={...left})=>({left,right})
const pose=(anatomy,expression={},preset='neutral')=>head.apply(rest,{anatomy,expression,preset}).head
const delta=(from,to,id,axis=2)=>1000*(to.anchor[id*3+axis]-from.anchor[id*3+axis])

test('lip sections project different parts of the surface independently',()=>{
  const base=pose(),field=id=>pose(both({[id]:100}))
  const shelf=field('lowerShelf'),groove=field('lowerUndercut')
  assert.ok(delta(base,shelf,12071)>1.3)
  assert.ok(Math.abs(delta(base,shelf,2967))<.15)
  assert.ok(delta(base,groove,2967)<-1)
  assert.ok(Math.abs(delta(base,groove,12071))<.2)
  assert.ok(delta(base,field('upperConvexity'),2908)>1)
  assert.ok(delta(base,field('lowerConvexity'),2880)>1)
  assert.ok(delta(base,field('upperCentrePad'),2907)>1.7)
  assert.ok(delta(base,field('lowerCleft'),2880)<-1)
  assert.ok(delta(base,field('upperInnerRoll'),2906,1)<-.25)
  assert.ok(delta(base,field('lowerInnerRoll'),12687,1)>.32)
  const taper=field('lipCornerTaper')
  assert.ok(delta(base,taper,6089,1)<-.3)
  assert.ok(delta(base,taper,3092,1)>.3)
  for(const [id,vertex] of [['lowerPairPad',3410],['upperWingPad',6420]]){
    const moved=pose({left:{[id]:100}})
    assert.ok(delta(base,moved,vertex)>1,id)
    assert.ok(Math.abs(delta(base,moved,head.mirrorVertex(vertex)))<.05,id)
  }
})

test('a thin side pad stays oriented when a smile stretches the upper lip',()=>{
  for(const preset of ['lena','noa']){
    const base=pose(undefined,'smile',preset)
    for(const upperCentrePad of [-50,70]){
      const right={upperCentrePad,upperWingPad:-80,upperConvexity:-80,upperInnerRoll:40}
      const next=pose({right},'smile',preset)
      assert.equal(folded(data.triangles,base.anchor,next.anchor),false,preset)
    }
  }
})
