import test from 'node:test'
import assert from 'node:assert/strict'
import {alignParts} from '../../src/conform/alignment.ts'
import {rig,read} from '../support/shape.mjs'
test('native alignment on a translated, rotated, scaled head with linked teeth and eyes',async()=>{
  const b=await rig()
  const h=await b.enableHead({bytes:await read('public/head/model-v1.bin')})
  const base=h.neutral({preset:'mira'})
  const names=['head','teeth','eyeLeft','eyeRight']
  const transformed=Object.fromEntries(names.map(k=>[k,base[k].map((x,i)=>i%3===0?base[k][i+1]*1.3+12:i%3===1?-base[k][i-1]*1.3-8:x*1.3+30)]))
  const {parts,transforms}=await alignParts(transformed,base)
  assert.ok(Math.abs(transforms.head.scale-1/1.3)<.0001)
  for(const name of names){
    const rms=Math.sqrt(parts[name].reduce((s,x,i)=>s+(x-base[name][i])**2,0)/parts[name].length)
    assert.ok(rms<.001,name+' RMS cm '+rms)
  }
  const fixed=await alignParts(transformed,base,{translation:false})
  assert.deepEqual(fixed.parts.head,transformed.head)
  const teeth=await alignParts({teeth:transformed.teeth},base)
  assert.ok(Math.abs(teeth.transforms.teeth.scale-1/1.3)<.0001)
  await assert.rejects(alignParts({teeth:base.teeth.map(()=>0)},base),/Cannot align/)
})
