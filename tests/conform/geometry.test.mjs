import test from 'node:test'
import assert from 'node:assert/strict'
import {readGLB,readOBJ} from '../../src/conform/geometry.js'
import {layout,slots,templateOBJ} from '../../src/conform/topology.js'
import {matchTemplate} from '../../src/conform/match.js'
import {alignParts} from '../../src/conform/alignment.js'
import {rig,read} from '../../scripts/qa/shape.mjs'

function reverseOrder(mesh){
  const n=mesh.positions.length/3
  return {...mesh,positions:mesh.positions.map((_,i)=>mesh.positions[(n-1-Math.floor(i/3))*3+i%3]),triangles:mesh.triangles.map(i=>n-1-i)}
}
for(const name of Object.keys(slots))test(name+' template, reordered UVs, either quad diagonal and split seams',async()=>{
  const t=await layout(name)
  const p=Float32Array.from({length:t.count*3},(_,i)=>.017*i)
  const m=readOBJ(templateOBJ(t,p))
  const perm=reverseOrder(m)
  assert.deepEqual(matchTemplate(m,t,{byUV:false}).positions,p)
  assert.deepEqual(matchTemplate(perm,t).positions,p)
  assert.throws(()=>matchTemplate(perm,t,{byUV:false}),/connections/)
  const corners=[]
  for(let i=0;i<t.faces.length;i+=4){
    const [a,b,c,d]=t.faces.subarray(i,i+4)
    if(d<0)corners.push(a,b,c)
    else corners.push(b,c,d,b,d,a)
  }
  const split={
    positions:Float32Array.from({length:t.vertex.length*3},(_,i)=>p[3*t.vertex[Math.floor(i/3)]+i%3]),
    triangles:Uint32Array.from(corners),tex:Int32Array.from(corners,i=>t.tex[i]),
    uv:t.uv.map((x,i)=>i%2?1-x:x*.5)
  }
  const result=matchTemplate(reverseOrder(split),t)
  assert.deepEqual(result.positions,p)
  assert.equal(result.split,t.vertex.length-t.count)
  assert.equal(result.mode,'packed atlas · flipped V')
  const seen=new Set()
  const k=t.vertex.findIndex(v=>{if(seen.has(v))return true;seen.add(v);return false})
  split.positions[3*k]+=1
  assert.throws(()=>matchTemplate(split,t),/seam/)
})
test('reject malformed, degenerate, out-of-bounds, and duplicated geometry',async()=>{
  const v='v 0 0 0\nv 1 0 0\nv 0 1 1\n'
  const m=readOBJ(v+'f -1 -2 -3\n')
  assert.deepEqual(Array.from(m.triangles),[2,1,0])
  assert.throws(()=>readOBJ(v+'f 1 6 2'),/index/)
  assert.throws(()=>readOBJ(v+'v 1 inf 0\nf 1 2 3'),/coordinates/)
  assert.throws(()=>readGLB(new Uint8Array(60)),/GLB/)
  const t=await layout('eyeLeft')
  const input=readOBJ(templateOBJ(t,new Float32Array(t.count*3)))
  input.triangles.copyWithin(0,3,6)
  input.tex.copyWithin(0,3,6)
  assert.throws(()=>matchTemplate(input,t),/Duplicated/)
})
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
