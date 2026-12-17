import test from 'node:test'
import assert from 'node:assert/strict'
import {alignFlow} from '../../src/hair-studio/line-field.js'
import {followMesh,rootHold} from '../../src/hair-studio/flow.js'
import {N,stride,guides,settings,style,children,validateGroom,region} from '../../src/hair-studio/curves.js'
import {fitDefaults,encodeAsset,decodeAsset,finishSolve} from '../../src/hair-studio/import.js'
import {unpackFlowMap} from '../../src/hair-studio/flow-map.js'
import * as T from 'three'
import {settle} from '../../src/hair-studio/settle.js'
import {contactField} from '../../src/hair-studio/contact.js'
import {sampleBust,isolateHair} from '../../src/hair-studio/key.js'

const triangle={
  positions:Float32Array.of(0,0,0,1,0,0,0,1,0),indices:Uint32Array.of(0,1,2),
  flowMap:{width:3,height:1,gray:Uint8Array.of(0,128,255),uv:Uint16Array.of(0,0,65535,0,0,65535)}
}
test('flow maps survive pending and solved archives, odd byte counts and shared labels',()=>{
  const paths={src:new Float32Array(2*stride),fibers:new Float32Array(3*stride),links:Uint16Array.of(0,1,0)}
  const labels={guideLockId:Int32Array.of(-2,16),renderLockId:Int32Array.of(-2,16,-2)}
  for(const asset of [triangle,{...triangle,...paths},{...triangle,...paths,...labels}]){
    const bytes=encodeAsset(asset)
    const offset=new Uint8Array(bytes.byteLength+1)
    offset.set(new Uint8Array(bytes),1)
    const copy=decodeAsset(offset.subarray(1))
    assert.deepEqual(copy,asset)
    const {triangleUv,baseColorTex}=unpackFlowMap(copy.flowMap,3)
    assert.deepEqual([...triangleUv],[0,0,1,0,0,1])
    assert.deepEqual([...baseColorTex.rgba8],[0,0,0,255,128,128,128,255,255,255,255,255])
    structuredClone({triangleUv,baseColorTex},{transfer:[triangleUv.buffer,baseColorTex.rgba8.buffer]})
    assert.deepEqual(encodeAsset(copy),bytes)
  }
})
test('reject malformed flow payloads before constructing geometry',()=>{
  const {flowMap}=triangle
  const bytes=encodeAsset(triangle)
  for(const [i,value] of [[5,0],[5,1025],[6,2048],[7,2],[7,1]]){
    const invalid=bytes.slice(0)
    new Uint32Array(invalid,0,8)[i]=value
    assert.throws(()=>decodeAsset(invalid),/Invalid/)
  }
  for(const n of [20,31,bytes.byteLength-1])assert.throws(()=>decodeAsset(bytes.slice(0,n)),/Invalid/)
  for(const invalid of [{width:1.5},{uv:new Uint16Array(5)},{gray:new Uint8Array(2)}])
    assert.throws(()=>encodeAsset({...triangle,flowMap:{...flowMap,...invalid}}),/flow map/)
})
test('texture sampling follows the material channel, transform and origin across subdivision',t=>{
  const data=Uint8ClampedArray.of(255,0,0,255,0,255,0,255,0,0,255,255,255,255,255,255)
  const prior=globalThis.document
  t.after(()=>{if(prior)globalThis.document=prior;else delete globalThis.document})
  globalThis.document={createElement:()=>({getContext:()=>({drawImage(){},getImageData:()=>({data})})})}
  const map=new T.Texture({width:2,height:2})
  map.channel=1
  map.repeat.set(.5,.5)
  map.offset.set(.25,.125)
  map.flipY=false
  const geometry=new T.BufferGeometry()
  geometry.setAttribute('position',new T.Float32BufferAttribute([0,0,0,1,0,0,0,1,0],3))
  geometry.setAttribute('uv1',new T.Float32BufferAttribute([0,0,1,0,0,1],2))
  const mesh=new T.Mesh(geometry,new T.MeshBasicMaterial({map}))
  for(const flip of [false,true]){
    map.flipY=flip
    const sample=sampleBust(mesh),{uv,gray}=sample.flowMap
    assert.deepEqual([...gray],[54,182,18,255])
    assert.equal(uv.length,sample.indices.length*2)
    for(let i=0;i<sample.indices.length;i++){
      const u=sample.positions[3*i]*.5+.25,v=sample.positions[3*i+1]*.5+.125
      assert.ok(Math.abs(uv[2*i]/65535-u)<.00001)
      assert.ok(Math.abs(uv[2*i+1]/65535-(flip?v:1-v))<.00001)
    }
  }
  map.repeat.set(2,2)
  assert.equal(sampleBust(mesh).flowMap,undefined)
  map.repeat.set(.5,.5)
  const group=new T.Group()
  group.add(mesh,new T.Mesh(geometry,new T.MeshBasicMaterial({map:map.clone()})))
  assert.equal(sampleBust(group).flowMap,undefined)
})

test('color key keeps separate UVs on opposite sides of a welded seam',()=>{
  const samples={
    indices:Uint32Array.of(0,1,2,3,1,2,0,2,4),points:new Float32Array(15),
    colors:Float32Array.of(.1,.1,.1,0,1,0,.1,.1,.1),
    flowMap:{...triangle.flowMap,uv:Uint16Array.from({length:18},(_,i)=>i)}
  }
  const hair=isolateHair(samples,'lime')
  assert.deepEqual([...hair.indices],[0,1,2,0,2,3])
  assert.deepEqual([...hair.flowMap.uv],[0,1,2,3,4,5,12,13,14,15,16,17])
  assert.equal(hair.flowMap.gray,samples.flowMap.gray)
})

test('line field smooths jitter without changing roots, reversing strands or bridging perpendicular crossings',()=>{
  const data=new Float32Array(42*stride)
  for(let i=0;i<42;i++)for(let j=0;j<N;j++){
    const x=(j-12)*.004,z=i<40?(i-20)*.0001:0
    if(i===41)continue
    const xyz=i===40?[0,0,x]:[i%2?x:-x,Math.sin(i+j*2)*.0008,z]
    data.set(xyz,i*stride+3*j)
  }
  const before=data.slice()
  alignFlow(data,N)
  let noise=0,original=0
  for(let i=0;i<42;i++){
    const root=i*stride
    assert.deepEqual(data.subarray(root,root+3),before.subarray(root,root+3))
    for(let p=root+3;p<root+stride;p+=3){
      const move=[0,1,2].map(d=>data[p+d]-before[p+d])
      assert.ok(Math.hypot(...move)<=.001501)
      if(i<40){
        assert.ok((data[p]-data[p-3])*(before[p]-before[p-3])>0)
        noise+=Math.abs(data[p+1]-data[p-2])
        original+=Math.abs(before[p+1]-before[p-2])
      }else assert.ok(Math.hypot(...move)<.0001)
    }
  }
  assert.ok(noise<original*.6)
})

test('editable guides are real render paths in the same zone and retain their source IDs',()=>{
  const n=guides+130
  const positions=new Float32Array(n*6)
  for(let i=0;i<n;i++){
    const x=i/n*.22-.11,z=i%2?.1:-.1
    positions.set([x,z,.11,x/2,z,.02],i*6)
  }
  const input={guideCount:1,guideOffsets:Int32Array.of(0,2),guidePositions:positions.slice(0,6),
    renderCount:n,renderPositions:positions,renderOffsets:Int32Array.from({length:n+1},(_,i)=>2*i),
    guideLockId:Int32Array.of(0),renderLockId:Int32Array.from({length:n},(_,i)=>i-42)}
  const result=followMesh(input,fitDefaults)
  const {src,fibers,links,renderLockId,guideLockId}=result
  assert.equal(src.length,guides*stride)
  assert.equal(links.length,n)
  assert.deepEqual(renderLockId,input.renderLockId)
  for(let i=0;i<guides;i++){
    const index=guideLockId[i]+42
    assert.equal(links[index],i)
    assert.deepEqual(src.subarray(i*stride,(i+1)*stride),fibers.subarray(index*stride,(index+1)*stride))
  }
  for(let i=0;i<n;i++){
    const p=links[i]*stride,q=i*stride
    assert.equal(region(src[p+15],src[p+17]),region(fibers[q+15],fibers[q+17]))
  }
})

test('new imports preserve source tips at zero frizz and clump, with opt-in for older styles',()=>{
  const s={...settings('custom'),fit:{...fitDefaults},density:200,clump:0,frizz:0,pending:false}
  validateGroom(s,true)
  assert.equal(s.fit.follow,true)
  assert.equal(s.fit.comb,false)
  const src=Float32Array.from({length:stride},(_,i)=>i%3===1?1.73-.004*Math.floor(i/3):.055)
  const base={src,fibers:Float32Array.from({length:s.density*stride},(_,i)=>src[i%stride]),links:new Uint16Array(s.density)}
  const styled=style(base,s,src.subarray(0,3))
  const {out}=children(base,styled,s)
  for(let i=0;i<s.density;i++)for(const j of [0,stride-3]){
    const k=i*stride+j
    assert.deepEqual(out.subarray(k,k+3),src.subarray(j,j+3))
  }
  assert.notDeepEqual(children(base,styled,{...s,frizz:25}).out,out)
  s.fit.follow='on'
  assert.throws(()=>validateGroom(s,true),/Invalid/)
  delete s.fit.follow
  validateGroom(s,true)
  const legacy=children(base,styled,s)
  assert.notDeepEqual(legacy.out,out)
  s.fit.follow=false
  assert.deepEqual(children(base,styled,s),legacy)
})

test('root hold follows the supported portion, weighting long drapes more than wisps',()=>{
  function path(length){
    const points=new Float32Array(stride)
    for(let i=0;i<N;i++)points.set([.085,1.72-i*length/(N-1),.01],3*i)
    return points
  }
  const short=path(.06),medium=path(.24),long=path(.6)
  assert.ok(rootHold(short)>rootHold(medium))
  assert.ok(rootHold(medium)>rootHold(long))
  assert.ok(rootHold(Float32Array.of(...short,...long))<rootHold(medium))
  assert.ok(Number.isFinite(rootHold(new Float32Array(stride))))
})

test('growing hair chooses the finish once without changing the input draft',()=>{
  const draft={...settings('custom'),pending:true,fit:{...fitDefaults},edits:[{op:'Comb'}]}
  const fibers=new Float32Array(stride)
  for(let i=0;i<N;i++)fibers.set([.07,1.7-i*.003,.01],3*i)
  const curves={fibers,links:Uint16Array.of(0)}
  const result=finishSolve(draft,curves)
  validateGroom(result,true)
  assert.equal(result.pending,false)
  assert.equal(result.density,1)
  assert.equal(result.hold,rootHold(fibers))
  assert.deepEqual(result.edits,[])
  assert.equal(draft.pending,true)
  assert.equal(draft.edits.length,1)
  const old=finishSolve({...draft,fit:{comb:true}},curves)
  assert.equal(old.hold,40)
  assert.equal(old.frizz,3)
})

test('follow mesh keeps the fill close to loose lengths far from the scalp',()=>{
  const s={...settings('custom'),fit:{...fitDefaults},density:200,clump:0,frizz:0,pending:false}
  const src=Float32Array.from({length:stride},(_,k)=>[.101,1.7-.021*Math.floor(k/3),-.023][k%3])
  const base={src,fibers:Float32Array.from({length:s.density*stride},(_,i)=>src[i%stride]),links:new Uint16Array(s.density)}
  const {out,inner}=children(base,style(base,s,src.subarray(0,3)),s)
  assert.ok(inner.some(Boolean)&&inner.some(v=>!v))
  const spread=j=>{
    let peak=0
    for(let i=0;i<out.length;i+=stride){
      const k=3*j
      peak=Math.max(peak,Math.hypot(out[i+k]-src[k],out[i+k+1]-src[k+1],out[i+k+2]-src[k+2]))
    }
    return peak
  }
  assert.ok(spread(6)>.01)
  assert.ok(spread(15)<.006)
})

test('draping starts before the collar, keeps the approach side and leaves unblocked fibers alone',()=>{
  const box=new T.BoxGeometry(.36,.18,.16).translate(0,1.36,0)
  const field=contactField([{positions:box.attributes.position.array,index:box.index.array}])
  const lock=z=>Float32Array.from({length:stride},(_,i)=>[.11,1.69-.018*Math.floor(i/3),z][i%3])
  const src=Float32Array.of(...lock(.024),...lock(-.024),...lock(.14))
  const make=()=>{
    const styled={out:src.slice(),holds:new Float32Array(3)}
    const fibers={out:src.slice(),ids:Uint16Array.of(0,1,2)}
    assert.equal(settle(styled,fibers,field,{base:{links:fibers.ids}}).touched,2)
    for(const p of [styled.out,fibers.out]){
      assert.deepEqual(p.slice(2*stride),src.slice(2*stride))
      for(const offset of [0,stride]){
        assert.deepEqual(p.slice(offset,offset+6),src.slice(offset,offset+6))
        const side=Math.sign(src[offset+2])
        assert.ok(p[offset+3*11+2]*side>.03)
        assert.ok(p[offset+stride-1]*side>.08)
        let length=0
        for(let i=offset+3;i<offset+stride;i+=3){
          length+=Math.hypot(...p.slice(i,i+3).map((v,d)=>v-p[i-3+d]))
          for(const t of [.25,.5,.75,1]){
            const point=p.slice(i,i+3).map((v,d)=>t*v+(1-t)*p[i-3+d])
            assert.ok(field.gap(...point)>0)
          }
        }
        assert.ok(Math.abs(length-.018*(N-1))<.015)
      }
    }
    return fibers.out
  }
  assert.deepEqual(make(),make())
})

test('a reduced preview retains the same followers without modifying the source or earlier frames',()=>{
  const s={...settings('custom'),fit:{...fitDefaults},density:100,clump:0,frizz:20,pending:false}
  const src=Float32Array.from({length:stride},(_,i)=>[.082,1.69-.006*Math.floor(i/3),-.017][i%3])
  const fibers=Float32Array.from({length:s.density*stride},(_,i)=>src[i%stride])
  const base={src,fibers,links:new Uint16Array(s.density)}
  const before=fibers.slice()
  const styled=style(base,s,src.subarray(0,3))
  const all=children(base,styled,s)
  const metric=all.out.slice()
  const half=children(base,styled,s,50)
  for(let i=0;i<50;i++){
    assert.equal(half.inner[i],all.inner[2*i])
    assert.equal(half.shade[i],all.shade[2*i])
    assert.deepEqual(half.out.slice(i*stride,(i+1)*stride),all.out.slice(2*i*stride,(2*i+1)*stride))
  }
  half.out.fill(0)
  children(base,styled,{...s,clump:30})
  assert.deepEqual(all.out,metric)
  assert.deepEqual(children(base,styled,s).out,metric)
  assert.deepEqual(fibers,before)
})

test('filling the scalp preserves narrow locks hanging in front of the face',()=>{
  const opt={...settings('custom'),fit:{...fitDefaults},density:192,frizz:0,clump:0}
  function width(z){
    const src=Float32Array.from({length:stride},(_,i)=>[.03,1.72-.01*Math.floor(i/3),z][i%3])
    const fibers=Float32Array.from({length:opt.density*stride},(_,i)=>src[i%stride])
    const base={src,fibers,links:new Uint16Array(opt.density)}
    const {out}=children(base,style(base,opt,src.subarray(0,3)),opt)
    // Measure spread below the brow, where either lock is still close to the head.
    let peak=0
    for(let i=0;i<out.length;i+=stride)for(let k=36;k<=45;k+=3)
      peak=Math.max(peak,Math.abs(out[i+k]-src[k]))
    return peak
  }
  assert.ok(width(-.09)>.012)
  assert.ok(width(.11)<.003)
})

test('reduced strand density retains the same collision samples and path around the shoulders',()=>{
  const box=new T.BoxGeometry(.36,.18,.16).translate(0,1.36,0)
  const field=contactField([{positions:box.attributes.position.array,index:box.index.array}])
  const src=Float32Array.from({length:stride},(_,i)=>[.085,1.7-.019*Math.floor(i/3),.02][i%3])
  const count=72
  const fibers=Float32Array.from({length:count*stride},(_,i)=>{
    const n=Math.floor(i/stride)
    return src[i%stride]+(i%3===2?(n%9-4)*.008:0)
  })
  const base={src,fibers,links:new Uint16Array(count)}
  function fit(density){
    const s={...settings('custom'),density,frizz:5,fit:{...fitDefaults}}
    const styled=style(base,s,src.subarray(0,3))
    const paths=children(base,styled,s)
    const stats=settle(styled,paths,field,{base,groom:s})
    assert.ok(stats.touched>0)
    return {paths:paths.out,guides:styled.out}
  }
  const full=fit(count)
  for(const density of [2,19,36,95]){
    const reduced=fit(density)
    assert.deepEqual(reduced.guides,full.guides)
    for(let i=0;i<density;i++){
      const start=stride*Math.floor(i*count/density)
      assert.deepEqual(reduced.paths.subarray(i*stride,i*stride+stride),full.paths.subarray(start,start+stride))
    }
  }
})

test('aligning the inner layer preserves both ends and never increases its squared bend cost',()=>{
  const inner=Uint8Array.from({length:64},(_,i)=>i%2)
  const paths=new Float32Array(inner.length*stride)
  for(let i=0;i<inner.length;i++)for(let j=0;j<N;j++){
    const angle=4*j/(N-1)
    paths.set([.03*Math.sin(angle),.03*Math.cos(angle),.0001*i+.001*Math.sin(i+3*j)],i*stride+3*j)
  }
  function bends(points,start){
    let score=0,prev
    for(let j=3;j<stride;j+=3){
      const v=new T.Vector3().fromArray(points,start+j)
      v.sub(new T.Vector3().fromArray(points,start+j-3)).normalize()
      if(prev)score+=(1-prev.dot(v))**2
      prev=v
    }
    return score
  }
  const original=paths.slice()
  alignFlow(paths,N,inner)
  let better=0
  for(let i=0;i<inner.length;i++){
    const p=i*stride
    for(const k of [p,p+stride-3])assert.deepEqual(paths.slice(k,k+3),original.slice(k,k+3))
    for(let k=p;k<p+stride;k+=3){
      const step=Math.hypot(...paths.slice(k,k+3).map((v,d)=>v-original[k+d]))
      assert.ok(step<=(inner[i] ? .005001 : .001251))
    }
    const before=bends(original,p),after=bends(paths,p)
    assert.ok(after<=before+1e-5)
    if(after<before*.9)better++
  }
  assert.ok(better>inner.length/2)
})
