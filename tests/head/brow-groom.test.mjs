import test from 'node:test'
import assert from 'node:assert/strict'
import {Group} from 'three'
import {head,rest,data} from '../../scripts/precision/measure.mjs'
import {browStyle,browEnvelope,browWarp,createBrows} from '../../src/portrait/brows.js'
import {projector} from '../../src/portrait/attachment.js'
import {anatomy} from '../../src/head/anatomy.js'

const project=projector(data,false,true)
const neutral=head.apply(rest,{}).head
function groom(left={},opts={},m=.1){
  const parent=new Group()
  createBrows(parent)
  const geo=parent.getObjectByName('Individual brow hairs').geometry
  const style=browStyle(opts,m,{left})
  const deform=browWarp(geo,style,project)
  const sample=pose=>{
    const v=geo.attributes.position.array
    deform(v,pose)
    return v.slice()
  }
  return {style,sample,colors:geo.attributes.color.array}
}
test('strand direction, grouping, gauge and fan are independent per side and repeatable',()=>{
  const base=groom(),ref=base.sample(neutral),n=ref.length/2
  for(const key of ['hairBodyY','hairBrush','hairTuft','hairGauge','hairFan','hairSpread']){
    const change={[key]:65},edit=groom(change),p=edit.sample(neutral)
    assert.notEqual(edit.style.key,base.style.key)
    assert.deepEqual(p.subarray(0,n),ref.subarray(0,n))
    assert.ok(p.subarray(n).some((x,i)=>Math.abs(x-ref[n+i])>1e-6),key)
    assert.deepEqual(p,groom(change).sample(neutral))
    assert.deepEqual(head.apply(rest,{anatomy:{left:change}}).head.anchor,neutral.anchor)
    if(['hairBrush','hairTuft','hairGauge'].includes(key))
      assert.deepEqual(browEnvelope(base.style,[0,.3,.5,.9]),browEnvelope(edit.style,[0,.3,.5,.9]))
  }
})
test('strand roots follow an asymmetric pose and return to rest',()=>{
  const g=groom({hairTuft:80,hairFan:60,hairBodyY:-25,hairBrush:80})
  const p=g.sample(neutral)
  const q=g.sample(head.apply(rest,{expression:{frontalMedialL:1}}).head)
  let travel=0
  for(let j=p.length/2+1;j<p.length;j+=42)travel=Math.max(travel,q[j]-p[j])
  assert.ok(travel>.002)
  assert.deepEqual(g.sample(neutral),p)
})
test('extreme combinations keep all ribbon vertices attached and colors in range',()=>{
  for(const sign of [1,-1])for(const m of [0,1])for(const browLength of [0,100]){
    const all=Object.fromEntries(anatomy.Brows.filter(k=>k.groom).map(k=>[k.id,sign*100]))
    const g=groom(all,{browLength,browSoftness:100,browDensity:100},m)
    const p=g.sample(neutral)
    assert.ok(g.colors.every(v=>v>=0&&v<=1))
    assert.ok(p.every(Number.isFinite))
    let unbound=0
    for(let i=1;i<p.length;i+=3)if(p[i]<1.5||p[i]>1.72)unbound++
    assert.equal(unbound,0,JSON.stringify({sign,m,browLength,unbound}))
  }
})
