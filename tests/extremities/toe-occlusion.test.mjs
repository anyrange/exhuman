import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createFootDetail} from '../../src/extremities/foot-detail.js'
import {createToeOcclusion} from '../../src/extremities/toe-occlusion.js'

// Two synthetic skin patches in the canonical forefoot chart.
function walls(spacing=.0025,steps=Math.ceil(.015/spacing)){
 const n=steps*2+1,N=n*n,p=new Float32Array(6*N),normal=new Float32Array(6*N),t=[]
 for(let j=0;j<n;j++)for(let i=0;i<n;i++){
   const h=j*n+i
   for(const k of [h,h+N]){
     p[3*k]=k<N?.16:.162
     p[3*k+1]=.02+(i-steps)*spacing
     p[3*k+2]=.16+(j-steps)*spacing
     normal[3*k]=k<N?1:-1
   }
   if(i<n-1&&j<n-1){
     t.push(h,h+1,h+n,h+n,h+1,h+n+1)
     const m=h+N
     t.push(m,m+n,m+1,m+n,m+n+1,m+1)
   }
 }
 function pose(gap,dy=0,dz=0){
   const positions=p.slice()
   for(let i=N;i<2*N;i++){positions[3*i]=.16+gap;positions[3*i+1]+=dy;positions[3*i+2]+=dz}
   return positions
 }
 const active=new Uint8Array(2*N).fill(1),body={anchor:p,triangles:new Uint32Array(t)},target=new Float32Array(2*N)
 return {pose,normal,body,active,target,i:(N-1)/2,N}
}

test('obscurance follows current wall separation, releases and scrubs without history',()=>{
  const {pose,normal,body,active,target,i,N}=walls()
  const update=createToeOcclusion(body,active)
  let previous=1
  for(const gap of [0,.001,.002,.004,.006,.008,.011]){
    update(pose(gap),normal,target)
    assert.ok(target.every(x=>x>=0&&x<=1))
    assert.ok(target[i]<=previous)
    assert.ok(Math.abs(target[i]-target[i+N])<1e-5)
    if(!gap)assert.ok(target[i]>.9)
    if(gap===.004)assert.ok(target[i]>.48&&target[i]<.59)
    previous=target[i]
  }
  assert.ok(target.every(x=>x===0))
  update(pose(.001),normal,target)
  const close=target.slice()
  update(pose(.168),normal,target) // one wrapped grid period
  assert.ok(target.every(x=>x===0))
  update(pose(.001),normal,target)
  assert.deepEqual(target,close)
})

test('contact stays smooth when samples slide past one another at different resolutions',()=>{
  for(const d of [.0015,.0025,.0035]){
    const {pose,normal,body,active,target,i}=walls(d)
    const update=createToeOcclusion(body,active)
    let previous
    for(let k=0;k<=16;k++){
      update(pose(.0005,d*k/16,d*k/16),normal,target)
      assert.ok(target[i]>.91&&target[i]<.98)
      if(k)assert.ok(Math.abs(previous-target[i])<.01)
      previous=target[i]
    }
  }
})

test('inactive patches, degenerate surfaces and back faces cannot cast shadows',()=>{
  const {pose,normal,body,active,target,N}=walls()
  const update=createToeOcclusion(body,active)
  const p=pose(.002)
  target.fill(1)
  update(p,normal.map(x=>-x),target)
  assert.ok(target.every(x=>x===0))
  update(p,new Float32Array(normal.length),target)
  assert.ok(target.every(x=>x===0))
  update(new Float32Array(p.length),normal,target)
  assert.ok(target.every(x=>x===0))
  for(const offset of [N,0]){
    active.fill(0,offset)
    target.fill(1)
    createToeOcclusion(body,active)(p,normal,target)
    assert.ok(target.every(x=>x===0))
  }
})

test('rigid motion across grid boundaries preserves the field and input buffers',()=>{
  const {pose,normal,body,active,target}=walls()
  const update=createToeOcclusion(body,active)
  const p=pose(.003),before=p.slice()
  update(p,normal,target)
  assert.deepEqual(p,before)
  const first=target.slice(),rotated=p.slice(),n=normal.slice()
  for(let j=0;j<p.length;j+=3){
    rotated[j]=-p[j+2]-.4
    rotated[j+1]=p[j+1]+.7
    rotated[j+2]=p[j]-.09
    n[j]=-normal[j+2];n[j+2]=normal[j]
  }
  update(rotated,n,target)
  assert.ok(target.every((x,k)=>Math.abs(x-first[k])<.0001))
})

test('the third shade channel follows the pose without changing baked visibility',()=>{
  const {body,pose,N,i}=walls()
  const buffer=size=>({itemSize:size,array:new Float32Array(2*N*size)})
  const attributes={footField:buffer(4),footVein:buffer(4),footStyle:buffer(4),footRelief:buffer(4),shade:buffer(4)}
  const {array}=attributes.shade
  for(let k=0;k<2*N;k++){array[4*k]=.25;array[4*k+1]=.75;array[4*k+3]=.5}
  const layer=createFootDetail({body,mesh:{geometry:{attributes}},settings:{left:{toeOcclusion:83,
    muscle:0,tendon:0,bone:0,achilles:0,pressure:0}}})
  const update=(gap,covered=false)=>layer.update({positions:pose(gap),pressure:new Float32Array(2*N),covered})
  const baseline=array.slice()
  update(.001)
  assert.ok(array[4*i+2]>.55&&array[4*i+2]<=.83)
  assert.ok(array.every((x,j)=>j%4===2||x===baseline[j]))
  const close=array.slice()
  update(.013)
  assert.deepEqual(array,baseline)
  update(.001,true)
  assert.deepEqual(array,baseline)
  update(.001)
  assert.deepEqual(array,close)
  layer.dispose()
  assert.deepEqual(array,baseline)
})

test('shorter reach keeps contact but releases open gaps on the selected foot',()=>{
  const {pose,normal,body,active,target,i,N}=walls(.0015)
  const settings={left:{toeShadowRange:5},right:{toeShadowRange:9}}
  const left=createToeOcclusion(body,active,settings)
  left(pose(.0055),normal,target)
  assert.ok(target.every(x=>x===0))
  left(pose(.0005),normal,target)
  assert.ok(target[i]>.86&&target[i+N]>.86)
  const other={...body,anchor:body.anchor.map((x,k)=>k%3===0?-x:x)}
  createToeOcclusion(other,active,settings)(pose(.0055),normal,target)
  assert.ok(target[i]>.10)
  // Two feet in contact, in the same spatial bin.
  other.anchor.set(body.anchor.subarray(0,N*3))
  const both=createToeOcclusion(other,active,settings)
  both(pose(.0055),normal,target)
  assert.ok(target.every(x=>x===0))
  both(pose(.002),normal,target)
  assert.ok(target[i]>.32&&Math.abs(target[i]-target[i+N])<.0001)
})
