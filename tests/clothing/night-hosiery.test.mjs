import test from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'

// Placement only uses the knit chart. Supply a synthetic detail flag so this
// exercises the marked design with no optional packages or body data.
const hooks=registerHooks({load(url,ctx,next){
  if(url.endsWith('/clothing/stocking-pack.js'))return {format:'module',shortCircuit:true,
    source:'export const stockingDetail=true,tearMasksLow=new Uint8Array(0)'}
  return next(url,ctx)
}})
const {dyeNightTights}=await import('../../src/clothing/night-hosiery.js')
hooks.deregister()

function cylinders(radius=.06){
  const points=[],faces=[],around=36
  for(const side of [-1,1]){
    for(let row=0;row<=56;row++){
      const start=points.length/3
      for(let i=0;i<around;i++){
        const angle=2*Math.PI*i/around
        points.push(side*.115+radius*Math.sin(angle),.16+row*.01,.015+radius*Math.cos(angle))
        if(!row)continue
        const a=start+i,b=start+(i+1)%around
        faces.push(a-around,b-around,b,b,a,a-around)
      }
    }
  }
  return {anchor:Float32Array.from(points),triangles:Uint32Array.from(faces)}
}

function plum(body,side='both'){
  const item={type:'stocking',side,regions:{
    band:{material:{shader:'rib'},fit:{highTop:true},contact:{}},
    leg:{material:{shader:'hosiery'}}
  }}
  dyeNightTights(item,['slipDress'],body)
  return item.damageBake
}

test('Plum reuses its neutral chart without sharing editable holes between wears',()=>{
  const body=cylinders()
  let reads=0
  body.triangles=new Proxy(body.triangles,{get(target,key){reads++;return target[key]}})
  const first=plum(body)
  assert.equal(first.marks.length,8)
  assert.ok(reads>0)
  const original=structuredClone(first)
  first.marks[0].point[0]=0
  first.marks[0].pattern.hole=4
  first.marks.pop()
  reads=0
  assert.deepEqual(plum(body),original)
  assert.equal(reads,0,'a second pair does not rebuild the placement shell')
})

test('a different cut, body chart or topology cannot inherit previous anchors',()=>{
  const body=cylinders(),full=plum(body)
  const right=plum(body,'right')
  assert.ok(right.marks.length>0&&right.marks.every(mark=>mark.side==='r'))
  assert.deepEqual(plum(body),full)
  body.anchor=cylinders(.055).anchor
  const resized=plum(body)
  assert.notDeepEqual(resized,full)
  assert.deepEqual(resized,plum(cylinders(.055)))
  body.triangles=new Uint32Array()
  assert.equal(plum(body),undefined)
  assert.equal(plum(),undefined)
})
