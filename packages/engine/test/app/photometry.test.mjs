import assert from 'node:assert/strict'
import test from 'node:test'
import {lightTarget,searchLight} from '../../src/app/appearance/photometry.js'

function image(value){
  const width=360,height=320,data=new Uint8ClampedArray(width*height*4)
  for(let y=0;y<height;y++)for(let x=0;x<width;x++){
    const v=value(x,y)
    data.set([v,v,v,255],(y*width+x)*4)
  }
  return {data,width,height}
}

test('fixed cheek samples distinguish reversed shading with the same mean',()=>{
  const source=image(x=>x<180?90:160)
  const target=lightTarget(source,[80,50],[280,50],[180,272])
  assert.equal(target.score(source),0)
  assert.ok(target.score(image(x=>x<180?160:90))>30)
  const missing=image(()=>120)
  missing.data.fill(0)
  assert.equal(target.score(missing),Infinity)
  assert.equal(lightTarget(missing,[80,50],[280,50],[180,272]),undefined)
  assert.equal(lightTarget(source,[80,50],[138,50],[110,110]),undefined)
})

test('bounded light fit respects rejected geometry and retains the original state on no improvement',async()=>{
  const state={look:{keyPower:100},head:{anatomy:{right:{cheekCurve:95}}}}
  const cost=s=>Math.abs(112-s.look.keyPower)+Math.abs(100-s.head.anatomy.right.cheekCurve)
  const step=async()=>{}
  const result=await searchLight(state,cost,()=>false,step,30)
  assert.equal(result.state.look.keyPower,112)
  assert.equal(result.state.head,state.head)
  assert.equal(state.look.keyPower,100)
  const fit=await searchLight(result.state,cost,()=>true,step,30)
  assert.equal(fit.state.head.anatomy.right.cheekCurve,100)
  assert.equal(state.head.anatomy.right.cheekCurve,95)
  assert.equal((await searchLight(fit.state,cost,()=>true,step,30)).state,fit.state)
  await assert.rejects(searchLight(state,cost,()=>true,()=>{throw Error('cancelled')},30),/cancelled/)
})
