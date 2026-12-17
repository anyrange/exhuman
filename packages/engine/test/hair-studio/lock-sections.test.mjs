import test from 'node:test'
import assert from 'node:assert/strict'
import {Vector3} from 'three'
import {N,stride} from '../../src/hair-studio/curves.js'
import {viewDirections,viewWeights,validExposure,resolution,blockSize,blocksPerFiber} from '../../src/hair-studio/locks/view-bins.js'
import {bakeExposure,exposureClassifier} from '../../src/hair-studio/locks/exposure.js'
import {sectionSelection,packedTangent} from '../../src/hair-studio/locks/render-sections.js'

test('each lattice vertex selects itself, including the six poles, and weights reconstruct the camera',()=>{
  const directions=viewDirections(),ids=new Int16Array(3),weights=new Float64Array(3)
  assert.equal(directions.length,66*3)
  for(let i=0;i<66;i++){
    viewWeights(...directions.slice(i*3,i*3+3),ids,weights)
    assert.ok(weights[ids.indexOf(i)]>.999999)
  }
  const q=new Vector3(),v=new Vector3()
  for(let x=-6;x<=6;x++)for(let y=-6;y<=6;y++)for(let z=-6;z<=6;z++){
    if(!x&&!y&&!z)continue
    viewWeights(x,y,z,ids,weights)
    assert.ok(ids.every(i=>i>=0&&i<66))
    assert.ok(weights.every(w=>w>=0&&w<=1))
    assert.ok(Math.abs(weights[0]+weights[1]+weights[2]-1)<1e-9)
    q.set(0,0,0)
    for(let i=0;i<3;i++){
      v.fromArray(directions,3*ids[i])
      q.addScaledVector(v,weights[i]/v.manhattanLength())
    }
    assert.ok(q.normalize().distanceTo(v.set(x,y,z).normalize())<1e-6)
  }
  assert.throws(()=>viewWeights(0,0,0,ids,weights),/direction/)
  directions.fill(0)
  assert.equal(viewDirections()[0],-1)
})

test('the packed bake and camera draw list agree with direct classification at 66 views',()=>{
  const count=95,rig={parent:new Uint16Array(3)},fiberLocks=new Uint16Array(count)
  const out=new Float32Array(count*stride),ids=new Uint16Array(count)
  for(let i=0;i<count;i++){
    ids[i]=i;fiberLocks[i]=i%3
    for(let j=0;j<N;j++)out.set([(i/count-.5)*.004,1.65-.015*j,.047+.00001*i],i*stride+3*j)
  }
  const input={ids,out},exposure=bakeExposure(input,rig,fiberLocks)
  const select=exposureClassifier(input,rig,fiberLocks)
  const flags=new Uint8Array(count*6),words=Math.ceil(flags.length/32)
  assert.equal(exposure.masks.byteLength,words*66*4)
  assert.ok(validExposure(exposure,count))
  const view=sectionSelection({exposure,rig,fiberLocks})
  for(let i=0;i<66;i++){
    const v=new Vector3().fromArray(exposure.directions,3*i)
    const a=new Vector3(v.z,0,-v.x).normalize()
    if(!a.lengthSq())a.x=1
    const b=new Vector3().crossVectors(v,a)
    select(a.toArray(),b.toArray(),v.toArray(),flags)
    const n=view.select(v.x,v.y,v.z)
    let j=0
    for(let k=0;k<flags.length;k++){
      assert.equal((exposure.masks[i*words+(k>>>5)]>>>(k&31))&1,flags[k])
      if(!flags[k])continue
      const code=view.drawList.image.data[j++]
      assert.equal(code>>3,k)
      assert.equal(view.influence[code&7],1)
    }
    assert.equal(n,j)
    assert.equal(exposure.masks[(i+1)*words-1]>>>(flags.length&31),0)
    const serial=view.drawList.version,massVersion=view.represented.version
    assert.equal(view.select(v.x,v.y,v.z),j)
    assert.equal(view.drawList.version,serial)
    assert.equal(view.represented.version,massVersion)
  }
  const bad={...exposure,masks:exposure.masks.subarray(1)}
  assert.throws(()=>sectionSelection({exposure:bad,rig,fiberLocks}),/exposure/)
  view.drawList.dispose();view.represented.dispose()
})

test('overlapping sections draw once and remove the right fractional mass from their own lock',()=>{
  const directions=viewDirections(),masks=new Uint32Array(66*2)
  const fiberLocks=Uint16Array.of(0,0,1,1,1,1),rig={parent:new Uint16Array(2)}
  const indices=new Int16Array(3),weights=new Float32Array(3)
  viewWeights(.05,.05,.9,indices,weights)
  for(let i=0;i<3;i++){
    masks[indices[i]*2]=(1<<0)|(1<<31)
    masks[indices[i]*2+1]=1<<3
  }
  masks[indices[1]*2]|=1<<6
  const view=sectionSelection({exposure:{resolution,blockSize,blocksPerFiber,directions,masks},rig,fiberLocks})
  assert.equal(view.select(.05,.05,.9),4)
  assert.equal(view.fiberCount,3)
  const mass=view.represented.image.data
  assert.ok(mass[0]>.5&&mass[0]<1)
  assert.equal(mass[7],.25)
  assert.equal(mass[11],.25)
  const serial=view.drawList.version,resident=view.represented.version,last=mass[0]
  assert.equal(view.select(.06,.05,.89),4)
  assert.ok(mass[0]>last)
  assert.equal(view.drawList.version,serial)
  assert.ok(view.represented.version>resident)
  view.drawList.dispose();view.represented.dispose()
})

test('packed local tangents stay finite at cut endpoints and follow turns through either hemisphere',()=>{
  const frame={normals:[1,0,0],binormals:[0,1,0],tangents:[0,0,1]},points=new Float32Array(stride)
  for(let x=-5;x<=5;x++)for(let y=-5;y<=5;y++)for(let z=-5;z<=5;z++){
    points.set([x,y,z],3)
    const code=packedTangent(frame,0,points,0,0)
    assert.equal(Math.fround(code),code)
    const a=code%2048/1023-1,b=Math.floor(code/2048)/1023-1,c=1-Math.abs(a)-Math.abs(b)
    const q=new Vector3(a+Math.min(0,c)*Math.sign(a),b+Math.min(0,c)*Math.sign(b),c).normalize()
    const expected=x||y||z?new Vector3(x,y,z).normalize():new Vector3(0,0,1)
    assert.ok(q.distanceTo(expected)<.0021)
  }
})

test('refined blocks preserve attachment order without creating extra optical mass',()=>{
  const directions=viewDirections(),masks=new Uint32Array(66).fill(63)
  const fiberLocks=Uint16Array.of(0),rig={parent:Uint16Array.of(0)}
  const layout={capacity:24,risks:Uint8Array.of(0,0,0,0,1,1),error:Uint8Array.of(1,1,25,4,2,2),body:Uint8Array.of(0,0,0,1,1,1)}
  const view=sectionSelection({exposure:{resolution,blockSize,blocksPerFiber,directions,masks},rig,fiberLocks},layout)
  for(const [level,active,expected] of [[0,false,6],[0,true,8],[12,true,13],[12,false,7],[0,false,6]]){
    const n=view.select(0,0,1,level,active)
    assert.equal(n,expected)
    assert.equal(view.blockCount,6)
    assert.equal(view.bendCount,active?2:0)
    assert.equal(view.fiberCount,1)
    const codes=view.drawList.image.data.slice(0,n)
    assert.ok(codes.every((code,i)=>!i||(code&1048575)>=(codes[i-1]&1048575)))
    assert.ok(view.represented.image.data.every(m=>m===1))
    if(level&&active)assert.deepEqual(Array.from(codes,code=>code>>20),[0,0,1,2,1,2,3,4,5,6,3,4,5])
  }
  view.drawList.dispose();view.represented.dispose()
})
