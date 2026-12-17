import test from 'node:test'
import assert from 'node:assert/strict'
import {head as rig,data,rest} from '../../scripts/precision/measure.mjs'
import {cheekSignal,fitCheeks} from '../../src/app/appearance/cheeks.js'
import {location} from '../../src/app/appearance/transfer.js'
import {mapSize} from '../../src/skin/face-map.js'
import {motionGuard} from '../../src/precision/solve/parameters.js'

function chart(depth,tilt=0,occlude=false){
  return Array.from({length:mapSize**2},(_,i)=>{
    const [x,y]=location(i)
    if(occlude&&x<0)return [6,5,4]
    const dim=Math.exp(-(((y+45)/12)**2+((Math.abs(x)-50)/14)**2))
    const value=145*Math.exp(tilt*(x+y)-depth*dim)
    return [value,value,value]
  })
}

test('cheek sampling separates a local depression from exposure and broad light falloff',()=>{
  const flat=cheekSignal(chart(0,.002))
  const normal=cheekSignal(chart(.18)),tilted=cheekSignal(chart(.18,.002))
  assert.ok(flat.every(x=>Number.isFinite(x)&&Math.abs(x)<.15))
  assert.ok(Math.max(...normal)>12)
  assert.ok(normal.every((x,i)=>Math.abs(x-tilted[i])<.25))
  assert.ok(cheekSignal(chart(-.18)).some(x=>x< -12))
})

test('occluded cheeks and strong yaw skip fitting without rendering',async()=>{
  for(const yaw of [0,25]){
    const state={attachments:{faceReferenceFront:{camera:{yaw}}}}
    const fit=await fitCheeks(null,state,chart(.18,0,!yaw))
    assert.equal(fit.state,state)
    assert.equal(fit.info.changed,0)
  }
})

test('under-cheek depth follows one side and pad lift redistributes across the crest',()=>{
  const head={preset:'neutral'},base=rig.apply(rest,head).head.anchor.slice()
  for(const key of ['submalarDepth','malarShift']){
    const h={...head,anatomy:{left:{[key]:75}}}
    const now=rig.apply(rest,h).head.anchor
    let low=0,high=0,held=0
    for(let i=0;i<now.length;i+=3){
      const delta=(now[i+2]-base[i+2])*1000
      if(data.anchor[i]<0||data.anchor[i+1]>1.6)held=Math.max(held,Math.abs(delta))
      low=Math.min(low,delta);high=Math.max(high,delta)
    }
    assert.ok(held<.01)
    assert.ok(low< -1)
    assert.ok(key==='malarShift'?high>1:high<.01)
  }
})

test('cheek extremes preserve triangle orientation through blink, smile and jaw opening',()=>{
  for(const preset of ['neutral','iris','orion']){
    const safe=motionGuard(rig,data,{preset},true)
    for(const sign of [-1,1]){
      const side={submalarDepth:sign*65,buccalPad:-sign*54,malarShift:sign*28,middlePad:sign*30}
      assert.ok(safe({preset,anatomy:{left:side,right:side}}),preset)
    }
  }
})

// Isolate search and constraints from WebGL with a known linear response.
// The mesh and safety checks still run on the real rig.
test('the same search can deepen or soften cheeks, honors pins and restores the light',async()=>{
  const light={isDirectionalLight:true,castShadow:true,intensity:2,shadow:{intensity:.65},
    position:new (await import('three')).Vector3(3,2,1)}
  const ctx={body:{...data,head:rig},stage:{scene:{children:[light]}},
    fitIdentity:(_,s)=>({...rig.apply(rest,s.head),depth:s.head.anatomy?.left?.submalarDepth||0})}
  const state={attachments:{faceReferenceFront:{}},head:{preset:'neutral'},look:{}}
  const goal=cheekSignal(chart(.14))
  const probe={read:(_,model)=>goal.map(x=>x*model.depth/36)}
  for(const sign of [1,-1]){
    const fit=await fitCheeks(ctx,state,chart(sign*.14),probe,async()=>{})
    assert.ok(fit.info.changed)
    assert.ok(fit.info.end<fit.info.start*.2)
    for(const side of ['left','right'])assert.ok(fit.state.head.anatomy[side].submalarDepth*sign>27)
    assert.equal(state.head.anatomy,undefined)
  }
  const a=rig.apply(rest,state.head).head.anchor.slice()
  const b=rig.apply(rest,{...state.head,anatomy:{left:{submalarDepth:60}}}).head.anchor
  let pin=0
  for(let i=0;i<b.length;i++)if(Math.abs(a[i]-b[i])>Math.abs(a[pin]-b[pin]))pin=i
  state.head.precision={points:{[Math.floor(pin/3)]:[0,0,0]}}
  const blocked=await fitCheeks(ctx,state,chart(.14),probe,async()=>{})
  assert.equal(blocked.info.changed,0)
  await assert.rejects(fitCheeks(ctx,state,chart(.14),{read(){throw Error('test probe failure')}},async()=>{}),/test probe failure/)
  assert.deepEqual(light.position.toArray(),[3,2,1])
  assert.equal(light.intensity,2)
  assert.equal(light.shadow.intensity,.65)
})

test('rest volumes integrate independently and redistribution preserves sheet volume',async()=>{
  const {cheekColumns}=await import('../../src/head/cheek-volume.js')
  for(const cheekSeptum of [-100,0,100]){
    const {buccal,malar,sheet,area}=cheekColumns({cheekSeptum,buccalExtension:-60,malarVolume:80,cheekTransfer:50})
    const integral=h=>area*h.reduce((s,x)=>s+x,0)
    assert.ok(Math.abs(integral(buccal)+.60*7800)<1e-6)
    assert.ok(Math.abs(integral(malar)-.80*1900)<1e-6)
    assert.ok(Math.abs(integral(sheet))<1e-6)
    assert.ok(Math.min(...sheet)<-.5&&Math.max(...sheet)>.5)
    assert.ok(Math.min(...buccal)<-2&&Math.max(...buccal)<=0)
  }
})

test('cheek volume edits respect laterality, stay off lids, lips and teeth and survive animation',()=>{
  for(const preset of ['neutral','iris','orion','noa']){
    const base=rig.apply(rest,{preset}).head
    const safe=motionGuard(rig,data,{preset},true)
    for(const sign of [-1,1])for(const cheekSeptum of [-100,100]){
      const side={buccalExtension:-100*sign,cheekTransfer:100*sign,malarVolume:100*sign,cheekSeptum}
      const h={preset,anatomy:{left:side}}
      const model=rig.apply(rest,h).head
      let travel=0
      for(let i=0;i<model.anchor.length;i+=3){
        const d=Math.abs(model.anchor[i+2]-base.anchor[i+2])
        if(data.anchor[i]<.025||data.anchor[i+1]>1.595||data.anchor[i+1]<1.515)assert.equal(d,0)
        travel=Math.max(travel,d)
      }
      assert.ok(travel>.002)
      assert.deepEqual(base.teeth,model.teeth)
      assert.deepEqual(base.eyeLeft,model.eyeLeft)
      assert.ok(safe({preset,anatomy:{left:side,right:side}}),preset)
    }
  }
})
