import test from 'node:test'
import assert from 'node:assert/strict'
import {data,head,rest} from '../support/measure.mjs'
import {anatomy} from '../../src/head/anatomy.ts'
import {rangeOf} from '../../src/head/ranges.ts'

const both=(row,values={})=>({values,anatomy:{left:row,right:{...row}}})
const skin=(s,expression={})=>head.apply(rest,{...s,expression}).positions
const moved=(a,b,pick)=>{
  let most=0
  for(let i=0;i<data.anchor.length/3;i++)if(pick(i))most=Math.max(most,1000*Math.hypot(a[3*i]-b[3*i],a[3*i+1]-b[3*i+1],a[3*i+2]-b[3*i+2]))
  return most
}

test('the fold of the lid covers more with every step and leaves the rest of the face alone',()=>{
  const open=skin({}),away=i=>open[3*i+1]<1.575||open[3*i+1]>1.66
  for(const id of ['lidCover','lidDroop']){
    let last=0
    for(const amount of [25,50,100,150]){
      const p=skin(both({[id]:amount})),most=moved(p,open,()=>true)
      assert.ok(p.every(Number.isFinite))
      assert.ok(most>last,`${id} ${amount}: ${most}`)
      assert.ok(moved(p,open,away)<.05,id)
      last=most
    }
    assert.ok(last>1&&last<8,`${id}: ${last}`)
  }
})

test('a covered lid unrolls in a blink',()=>{
  const lids=Object.fromEntries(['lidCover','lidDroop'].map(id=>[id,rangeOf(id)[1]]))
  assert.ok(moved(skin(both(lids),{blink:1}),skin({},{blink:1}),()=>true)<.25)
})

test('the rows of the lid fold are part of the anatomy',()=>{
  const ids=Object.values(anatomy).flat().map(r=>r.id)
  for(const id of ['lidCover','lidDroop'])assert.equal(ids.filter(x=>x===id).length,1)
})
