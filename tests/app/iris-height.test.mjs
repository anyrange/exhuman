import {test} from 'node:test'
import assert from 'node:assert/strict'
import {irisFractions,neutralEyes,refineIris} from '../../src/app/auto-align/iris-height.js'

function portrait(sign=1,angle=0){
  const points=[]
  const set=(i,x,y)=>points[i]={x:sign*(x*Math.cos(angle)-y*Math.sin(angle)),
    y:x*Math.sin(angle)+y*Math.cos(angle),confidence:1}
  for(const [a,b,t,l,c,x] of [[33,133,159,145,468,-.11],[362,263,386,374,473,.11]]){
    set(a,x-.05,0);set(b,x+.05,0);set(t,x,.016);set(l,x,-.024)
    set(c,x,0);set(c+1,x+.02,0);set(c+3,x-.02,0)
  }
  return {points,photo:{height:800}}
}
test('iris fraction uses the lid opening and follows roll and mirrored detection',()=>{
  for(const sign of [-1,1])for(const angle of [0,.22,-.16])
    assert(irisFractions(portrait(sign,angle)).every(x=>Math.abs(x-.4)<1e-6))
})
test('skip low resolution, missing iris, blink, off-axis and conflicting eyes',()=>{
  for(const mutate of [
    d=>d.photo.height=120,d=>delete d.points[473],d=>d.points[468].confidence=0,
    d=>d.points[159].y=-.022,d=>d.points[468].x=-.14,d=>d.points[473].y=-.008
  ]){
    const data=portrait()
    mutate(data)
    assert.equal(irisFractions(data),undefined)
  }
})
test('posed eyes cannot drive an identity correction',()=>{
  assert(neutralEyes({expression:{browOuter:.2,lookY:0}}))
  for(const expression of ['blink','smile',{blinkL:1},{lookX:-.2},{lidRelax:.5}])
    assert(!neutralEyes({expression}))
  assert(!neutralEyes({rawExpression:{'CTRL_expressions.eyeLookUpR':.2}}))
})
test('solve up and down, respect available travel and require both eyes to improve',async()=>{
  for(const sign of [-1,1]){
    const goal=[.5-sign*.08,.5-sign*.07]
    const response=d=>[.5-d/800,.5-d/800]
    const result=await refineIris(goal,[.5,.5],{lo:-100,hi:100},response)
    assert.equal(result.delta,sign*60)
    const limited=await refineIris(goal,[.5,.5],{lo:-40,hi:40},response)
    assert.equal(limited.delta,sign*20)
  }
  const bounds={lo:-100,hi:100}
  assert.equal(await refineIris([.4,.4],[.5,.5],bounds,()=>[.4,.51]),undefined)
  assert.equal(await refineIris([.4,.4],[.5,.5],bounds,()=>undefined),undefined)
  for(const pair of [[.41,.41],[.5,.39]])
    assert.equal(await refineIris([.4,.4],pair,bounds,()=>assert.fail()),undefined)
})
