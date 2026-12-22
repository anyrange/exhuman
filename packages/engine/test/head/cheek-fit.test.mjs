import test from 'node:test'
import assert from 'node:assert/strict'
import {head as rig,data,rest} from '../support/measure.mjs'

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

test('rest volumes integrate independently and redistribution preserves sheet volume',async()=>{
  const {cheekColumns}=await import('../../src/head/cheek-volume.ts')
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
