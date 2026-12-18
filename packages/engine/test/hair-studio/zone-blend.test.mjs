import test from 'node:test'
import assert from 'node:assert/strict'
import * as curves from '../../src/hair-studio/curves.ts'
import {guides,stride,N,settings,preset,style,zoneOptions,zoneWeights,headRadius} from '../../src/hair-studio/curves.ts'

const base=preset('waves')
const roots=new Float32Array(guides*3)
for(let i=0;i<guides;i++)roots.set(base.src.subarray(i*stride,i*stride+3),i*3)

test('zone weights split the head and fade across the region borders',()=>{
  for(const [x,z] of [[0,0.1],[0.08,0],[0,-0.1],[0.05,0.048],[0.05,-0.052],[0.06,0.04]]){
    const w=zoneWeights(x,z)
    assert.ok(Math.abs(w[1]+w[2]+w[3]-1)<1e-12)
    for(const k of [1,2,3])assert.ok(w[k]>=0&&w[k]<=1)
  }
  assert.deepEqual(zoneWeights(0,0.1),{1:1,2:0,3:0})
  assert.deepEqual(zoneWeights(0.08,0),{1:0,2:1,3:0})
  const s={...settings(),zones:{2:{length:42}}}
  // Inside a zone the strand takes its value exactly; at the border it is halfway.
  assert.equal(zoneOptions(s,0.08,0).length,42)
  assert.equal(zoneOptions(s,0,-0.1).length,100)
  assert.ok(Math.abs(zoneOptions(s,0.05,0).length-71)<1e-9)
})

test('without zones the options are the groom itself',()=>{
  const s=settings()
  assert.equal(zoneOptions(s,0.08,0),s)
})

test('negative volume tightens a strand without pulling it under the scalp',()=>{
  const flat=style(base,{...settings(),zones:{2:{length:42}}},roots)
  const tight=style(base,{...settings(),zones:{2:{length:42,volume:-30}}},roots)
  let moved=0
  for(let i=0;i<guides;i++){
    const p=i*stride,root=headRadius(roots[3*i],roots[3*i+1],roots[3*i+2])
    for(let j=1;j<N;j++){
      const k=p+3*j
      const before=headRadius(flat.out[k],flat.out[k+1],flat.out[k+2])
      const after=headRadius(tight.out[k],tight.out[k+1],tight.out[k+2])
      if(after<before-1e-6)moved++
      // A point that started outside the scalp ellipsoid through its root stays outside it.
      if(before>=root)assert.ok(after>=root-0.01,`guide ${i} point ${j}: ${after} < ${root}`)
    }
  }
  assert.ok(moved>0,'the sides zone moved toward the head')
})

test('taper cuts the nape and the sides above the ears, not the crown or the fringe',()=>{
  const {taperCut}=curves
  assert.equal(taperCut(0,0,1.5,-0.08),0)
  assert.equal(taperCut(undefined,0,1.5,-0.08),0)
  // Nape, above the ear, crown, front hairline.
  const nape=taperCut(100,0,1.53,-0.09),ear=taperCut(100,0.075,1.6,0),crown=taperCut(100,0,1.73,-0.02),front=taperCut(100,0,1.69,0.1)
  assert.ok(nape>0.8&&nape<=0.85)
  assert.ok(ear>0.3&&ear<nape)
  assert.equal(crown,0)
  assert.equal(front,0)
  assert.ok(Math.abs(taperCut(50,0,1.53,-0.09)-nape/2)<1e-12)
})

test('a tapered groom keeps the crown and shortens the lowest strands',()=>{
  // The preset's guides grow from the top of the head. Bind them higher (crown) and at the nape.
  const moved=(dy,dz)=>roots.map((v,i)=>v+(i%3===1?dy:i%3===2?dz:0))
  // Past t=0.29 the shift from the authored root has faded out, so the span measures the cut.
  const span=(out,i)=>{
    const p=i*stride
    let d=0
    for(let j=Math.ceil(0.3*(N-1))+1;j<N;j++)d+=Math.hypot(out[p+3*j]-out[p+3*j-3],out[p+3*j+1]-out[p+3*j-2],out[p+3*j+2]-out[p+3*j-1])
    return d
  }
  const crown=moved(0.06,-0.04),nape=moved(-0.17,-0.1)
  const same=style(base,settings(),crown),kept=style(base,{...settings(),taper:80},crown)
  assert.deepEqual(kept.out,same.out)
  const flat=style(base,settings(),nape),short=style(base,{...settings(),taper:80},nape)
  for(let i=0;i<guides;i++)assert.ok(span(short.out,i)<0.6*span(flat.out,i))
})

test('validateGroom accepts a taper within 0..100 only',()=>{
  const ok={...settings(),taper:60}
  curves.validateGroom(ok,false)
  assert.throws(()=>curves.validateGroom({...settings(),taper:140},false))
})
