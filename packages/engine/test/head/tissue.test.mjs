import assert from 'node:assert/strict'
import test from 'node:test'
import {head,rest,data} from '../support/measure.mjs'
import {folded} from '../../src/precision/solve/step.ts'
import {browMuscles} from '../../src/head/brow-muscles.ts'
import {createTissue} from '../../src/head/tissue/index.ts'
import {registerSkull} from '../../src/head/tissue/skull.ts'
import {cable} from '../../src/head/tissue/path.ts'
import {potential,determinant} from '../../src/head/tissue/elastic.ts'
import {skipWithoutAddon} from '../support/assets.mjs'

const solver=createTissue(data)
const fit=(preset,expression={},tissue=false)=>head.apply(rest,{preset,expression,tissue}).head
const base=fit('neutral').anchor
const travel=(p,v,k=1)=>1000*(p[3*v+k]-base[3*v+k])

test('edge and tetrahedral forces agree with energy derivatives and reject reversed cells',()=>{
  const p=Float64Array.of(0,0,0, 3,.5,0, .3,2,.1, .9,.1,1.3)
  const edges=Float64Array.of(0,3,2.8,2, 6,9,2.1,.7)
  const tets=Float64Array.of(0,3,6,9,1/6,4)
  const g=p.slice(),tmp=p.slice()
  const energy=()=>potential(p,tmp,edges,tets)
  assert.ok(potential(p,g,edges,tets)>0)
  const h=1e-5
  for(let i=0;i<p.length;i++){
    const v=p[i]
    p[i]=v+h
    const a=energy()
    p[i]=v-h
    const b=energy()
    p[i]=v
    assert.ok(Math.abs((a-b)/(2*h)-g[i])<1e-6)
  }
  p[11]*=-1
  assert.ok(determinant(p,0,3,6,9)<0)
  assert.equal(energy(),Infinity)
})

test('a contracting cable wraps over a bony ridge and applies the gradient of its curved length',()=>{
  const front=(x,y,slope)=>{
    slope[0]=-.6*x;slope[1]=.12
    return 2.5-.3*x*x+.12*y
  }
  const measure=cable(front),p=Float64Array.of(-4,-1,0,4,2,.12)
  const route=[],g=new Float64Array(6)
  const length=measure(p,0,3,route)
  assert.ok(length>Math.hypot(8,3,.12)&&route.length>6)
  const energy=()=>measure(p,0,3,null,new Float64Array(6),7,2)
  assert.equal(measure(p,0,3,null,g,length+1,2),0)
  assert.ok(g.every(x=>x===0))
  assert.ok(measure(p,0,3,null,g,7,2)>0)
  for(let i=0;i<p.length;i++){
    const before=p[i],h=1e-6
    p[i]=before+h
    const a=energy()
    p[i]=before-h
    const b=energy()
    p[i]=before
    assert.ok(Math.abs((a-b)/(2*h)-g[i])<1e-6)
  }
})

test('zero activation, rigid origins and tangential skull constraints are respected',{skip:skipWithoutAddon('anatomy/atlas.json')},()=>{
  const original=base.slice(),p=fit('neutral',{blink:1}).anchor.slice(),copy=p.slice()
  assert.equal(solver.deform(base,p,{frontalMedialL:0,blink:1}),p)
  assert.deepEqual(p,copy)
  const q=solver.inspect(base,{frontalMedialL:.9,frontalLateralL:.85,corrugatorR:.7})
  const {normals,reference}=q
  assert.deepEqual(q.p.subarray(normals.length*4),reference.subarray(normals.length*4))
  let slip=0
  for(let j=0;j<normals.length;j+=3){
    let normal=0
    for(let i=j;i<j+3;i++){
      const d=q.p[i]-reference[i]
      normal+=d*normals[i];slip=Math.max(Math.abs(d),slip)
    }
    assert.ok(normal>=-1e-7,'only exterior contact may leave the tangent plane')
  }
  assert.ok(slip>.5&&q.stats.cells>5000&&q.stats.atlasHits>180&&q.stats.contactCount>0)
  assert.deepEqual(base,original)
  q.skin.fill(NaN)
  q.p.fill(NaN)
  assert.ok(solver.inspect(base,{frontalMedialL:.9,frontalLateralL:.85,corrugatorR:.7}).skin.every(Number.isFinite))
})

test('insertions lift, gather, depress, squeeze and return to rest through actual head path',{skip:skipWithoutAddon('anatomy/atlas.json')},()=>{
  const pose=expr=>fit('neutral',expr,true)
  let last=0
  for(const a of [.15,.4,.7,1]){
    const q=pose({frontalMedialL:a})
    assert.ok(!q.raw.some(Boolean))
    const delta=travel(q.anchor,5117)
    assert.ok(delta>last)
    last=delta
  }
  assert.ok(last>3)
  const outer=pose({frontalLateralL:1}).anchor
  assert.ok(travel(outer,5120)>3&&travel(outer,5118)>1)
  assert.ok(Math.abs(travel(outer,head.mirrorVertex(5120)))<.25)
  assert.ok(travel(pose({corrugatorL:1}).anchor,5120,0)<-2)
  assert.ok(travel(pose({depressorBrowL:1}).anchor,5117)<-2)
  assert.ok(travel(pose({procerus:1}).anchor,16044)<-2)
  const ring=pose({orbitalSqueezeL:1}).anchor
  assert.ok(travel(ring,5120)<-2&&travel(ring,4919)>.5)
  assert.equal(travel(ring,7636),0)
  const coactivated=pose({depressorBrowL:1,frontalMedialL:1}).anchor
  assert.ok(travel(coactivated,5117)<last)
  assert.deepEqual(pose({}).anchor,base)
  assert.deepEqual(pose({frontalLateralL:1}).anchor,outer)
})

test('tissue respects eyelid closure, globes, lash strip and dental vertices',{skip:skipWithoutAddon('anatomy/atlas.json')},()=>{
  const blink=fit('lena',{blink:1})
  const q=fit('lena',{blink:1,orbitalSqueezeL:1,frontalLateralR:.8},true)
  for(const id of ['teeth','eyeLeft','eyeRight','lashes','raw'])assert.deepEqual(q[id],blink[id])
  assert.ok(!folded(data.triangles,blink.anchor,q.anchor))
  assert.notDeepEqual(q.anchor,blink.anchor)
})

test('independent and opposing muscle actions conserve bulk volume over several fitted identities',{skip:skipWithoutAddon('anatomy/atlas.json')},()=>{
  for(const preset of ['neutral','lena','kai','noa']){
    const {anchor:a,teeth,eyeLeft,eyeRight}=fit(preset)
    const neutral=new Float32Array([...a,...teeth,...eyeLeft,...eyeRight])
    const skull=registerSkull(neutral,data.triangles)
    const poses=[...browMuscles.map(([id])=>({[id]:1})),head.expressionPresets.browFurrow.values,
      head.expressionPresets.browQuery.values,Object.fromEntries(browMuscles.map(([id])=>[id,1]))]
    for(const expr of poses){
      const {skin,stats,fibres,p,normals}=solver.inspect(neutral,expr,a)
      const detail=preset+' '+JSON.stringify(expr)+' '+JSON.stringify(stats)
      assert.ok(stats.energy<stats.initial&&stats.scale>.5&&stats.contactScale===1,detail)
      for(let j=0;j<normals.length;j+=3){
        const z=skull.front(p[j],p[j+1])
        assert.ok(z===null||p[j+2]>=z-1e-7,'deep fascia entered the skull '+detail)
      }
      assert.ok(stats.minJ>.2&&stats.maxJ<2,detail)
      assert.ok(Math.abs(stats.volume-1)<.01,detail)
      assert.ok(!folded(data.triangles,a,skin),detail)
      const active=fibres.filter(f=>f.activation>0)
      assert.ok(active.reduce((s,f)=>s+f.strain,0)/active.length<-.015,detail)
    }
  }
})
