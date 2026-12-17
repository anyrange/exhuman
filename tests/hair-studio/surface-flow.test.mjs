import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import {surfaceFibers} from '../../src/hair-studio/surface-flow.js'
import {children,style,N,stride,settings} from '../../src/hair-studio/curves.js'
import {encodeAsset,decodeAsset,fitDefaults,finishSolve} from '../../src/hair-studio/import.js'
import {trimFibers} from '../../src/hair-studio/trim.js'
import {scalpOrigin,earColliders} from '../../src/hair-studio/scalp-field.js'
import {isolateHair} from '../../src/hair-studio/key.js'

// Independent spherical fixtures. Rotate the raised edge, the fade and
// the texture together without telling the solver where the front is.
function cap(angle,flat=false){
  const geo=new T.BufferGeometry(),points=[],idx=[],uv=[],coverage=[]
  const n=60,size=128,gray=new Uint8Array(size*size)
  const u=Math.cos(angle),v=Math.sin(angle)
  for(let i=0;i<gray.length;i++)gray[i]=Math.round(80+40*Math.sin((i%size)*.6))
  for(let i=0;i<=n;i++)for(let j=0;j<=n;j++){
    const x=(j/n-.5)*1.5,z=(i/n-.5)*1.5
    const a=u*x-v*z,b=v*x+u*z,t=Math.hypot(a,b)
    const r=.098+(flat?0:.025*Math.max(0,1.5*z+.05))
    const k=t?r*Math.sin(t)/t:0
    points.push(k*a,1.61+r*Math.cos(t),.01+k*b)
    if(!i||!j||t>.73)continue
    const p=i*(n+1)+j
    for(const id of [p-n-2,p-n-1,p,p-n-2,p,p-1]){
      idx.push(id)
      uv.push(Math.round(65535*(id%(n+1))/n),Math.round(65535*Math.floor(id/(n+1))/n))
    }
    const weight=z<-.4?105:255
    coverage.push(weight,weight)
  }
  geo.setAttribute('position',new T.Float32BufferAttribute(points,3))
  geo.setIndex(idx)
  const map={width:size,height:size,gray,uv:Uint16Array.from(uv),coverage:Uint8Array.from(coverage)}
  return {geo,map}
}
const radius=()=>98

test('rotating the same raised rim rotates the root-to-tip direction, including a reversed flow',()=>{
  for(const angle of [0,Math.PI/2,Math.PI]){
    const {geo,map}=cap(angle)
    const result=surfaceFibers(geo,map,radius,500)
    assert.ok(result)
    const {fibers,widths}=result
    assert.equal(fibers.length,500*stride)
    assert.ok(fibers.every(Number.isFinite))
    assert.ok(widths.some(v=>v<50)&&widths.some(v=>v>200))
    let along=0
    for(let i=0;i<fibers.length;i+=stride){
      const end=i+stride-3
      const p=fibers.subarray(i,i+3)
      const dist=Math.hypot(...p.map((x,d)=>x-scalpOrigin[d]))
      assert.ok(Math.abs(dist-.098)<.0001)
      for(const ear of earColliders)assert.ok(Math.hypot(...p.map((x,d)=>(x-ear[d])/ear[d+3]))>1)
      along+=Math.sin(angle)*(fibers[end]-fibers[i])-Math.cos(angle)*(fibers[end+2]-fibers[i+2])
    }
    assert.ok(along/500>.015,'the inferred sweep should follow the input')
    if(!angle)assert.deepEqual(surfaceFibers(geo,map,radius,500),result)
  }
})

test('defer ambiguous, unsupported and hanging geometry to the volume solver',()=>{
  const {geo,map}=cap(0,true)
  assert.equal(surfaceFibers(geo,map,radius,500),undefined)
  const raised=cap(0)
  assert.equal(surfaceFibers(raised.geo,raised.map,()=>50,500),undefined)
  assert.equal(surfaceFibers(raised.geo,{...raised.map,coverage:undefined},radius,500),undefined)
  raised.geo.attributes.position.setY(0,1.35)
  assert.equal(surfaceFibers(raised.geo,raised.map,radius,500),undefined)
})

test('both key colours retain a graded transition separate from luminance',()=>{
  for(const key of ['lime','magenta']){
    const colors=Float32Array.from([[.1,.1,.1],[.1,.14,.1],[.1,1,.1]].flatMap(([r,g,b])=>key==='lime'?[r,g,b]:[g,r,g]))
    const sample={points:new Float32Array(15),indices:Uint32Array.of(0,1,2,1,2,3,2,3,4),colors,
      flowMap:{width:1,height:1,gray:Uint8Array.of(120),uv:new Uint16Array(18)}}
    const {flowMap}=isolateHair(sample,key)
    assert.equal(flowMap.coverage.length,2)
    assert.equal(flowMap.coverage[0],255)
    assert.ok(flowMap.coverage[1]>0&&flowMap.coverage[1]<255)
    assert.equal(flowMap.gray[0],120)
  }
})

test('taper survives the archive, preview subsampling and a scissors edit',()=>{
  const {geo,map}=cap(0)
  const shape={positions:geo.attributes.position.array,indices:Uint32Array.from(geo.index.array),flowMap:map}
  const curves=surfaceFibers(geo,map,radius,6)
  const solved={...shape,...curves,src:curves.fibers.slice(0,stride),links:new Uint16Array(6)}
  const volume={...solved}
  delete volume.widths
  for(const data of [shape,solved,volume]){
    const bytes=encodeAsset(data)
    assert.deepEqual(decodeAsset(bytes),data)
    assert.throws(()=>decodeAsset(bytes.slice(0,-1)),/Invalid/)
  }
  assert.throws(()=>encodeAsset({...solved,widths:new Uint8Array(6)}),/width/)
  assert.throws(()=>encodeAsset({...shape,flowMap:{...map,coverage:new Uint8Array(2)}}),/flow map/)
  const g=finishSolve({...settings('custom'),fit:{...fitDefaults}},solved)
  assert.equal(g.renderMode,'strands')
  assert.equal(g.clump,0)
  const styled=style(solved,g,solved.src.slice(0,3))
  const reduced=children(solved,styled,g,3)
  for(let i=0;i<3;i++){
    assert.deepEqual(reduced.widths.slice(i*N,i*N+N),solved.widths.slice(2*i*N,2*i*N+N))
    assert.deepEqual(reduced.out.slice(i*stride,i*stride+stride),solved.fibers.slice(2*i*stride,2*i*stride+stride))
  }
  reduced.widths.set(Array.from({length:N},(_,i)=>i*10))
  trimFibers(solved,reduced,{edits:[{op:'Scissors',cuts:[0,8.5]}]})
  assert.equal(reduced.widths[N-1],85)
})
