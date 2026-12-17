import test from 'node:test'
import assert from 'node:assert/strict'
import {N,stride,guides,settings,style,children,validateGroom} from '../../src/hair-studio/curves.js'
import {fitDefaults,encodeAsset,decodeAsset,validateGroomAsset} from '../../src/hair-studio/import.js'
import {commitTrim,trimFibers} from '../../src/hair-studio/trim.js'
import {lockInput} from '../../src/hair-studio/locks/session.js'
import {simulate} from '../../src/hair-studio/dynamics.js'

const count=20000
function recipe(){
  return {...settings('custom'),strandOnly:true,fit:{...fitDefaults},pending:false,density:count,clump:0,frizz:0}
}
// Synthetic portrait-local curves. Neighboring followers share a follicle
// ID, but keep independent paths and scissors keys.
function asset(locked=false){
  const src=new Float32Array(guides*stride),fibers=new Float32Array(count*stride)
  const links=new Uint16Array(count),follicleIds=new Uint32Array(count)
  for(let i=0;i<count;i++){
    const guide=links[i]=Math.floor(i/2)%guides
    follicleIds[i]=0xffffffff-Math.floor(i/2)
    for(let j=0;j<N;j++){
      const p=i*stride+j*3
      fibers[p]=guide/5000-.05+i*.0000001
      fibers[p+1]=1.7-j*.008
      fibers[p+2]=-.08+j*.002
    }
    if(i<guides*2&&!(i%2))src.set(fibers.subarray(i*stride,(i+1)*stride),guide*stride)
  }
  fibers[stride+3]=1e-26
  fibers[stride+6]=-0
  const result={strandOnly:true,src,fibers,links,follicleIds}
  if(locked){
    result.guideLockId=Int32Array.from({length:guides},(_,i)=>i-3)
    result.renderLockId=Int32Array.from(links,i=>result.guideLockId[i])
  }
  return result
}
const roots=paths=>paths.filter((_,i)=>i%stride<3)

test('HAI5 round-trips exact source paths and repeated unsigned IDs with and without signed lock labels',()=>{
  for(const locked of [false,true]){
    const data=asset(locked),bytes=encodeAsset(data)
    assert.deepEqual([...new Uint32Array(bytes,0,5)],[0x48414935,24,480,20000,Number(locked)])
    const padded=new Uint8Array(bytes.byteLength+4)
    padded.set(new Uint8Array(bytes),3)
    const loaded=decodeAsset(padded.subarray(3,-1))
    assert.deepEqual(loaded,data)
    assert.deepEqual(encodeAsset(loaded),bytes)
    assert.ok(!('positions' in loaded)&&!('indices' in loaded))
  }
})

test('HAI5 rejects malformed arrays, headers, lengths, links and coordinates before use',()=>{
  const data=asset()
  for(const bad of [{strandOnly:'yes'},{strandOnly:false},{positions:new Float32Array()},{indices:new Uint32Array()},
    {widths:new Uint8Array(count*N)},{flowMap:{}},{src:data.src.slice(stride)},{fibers:data.fibers.subarray(3)},
    {links:new Uint32Array(count)},{guideLockId:new Int32Array(guides)},{follicleIds:undefined},
    {follicleIds:new Int32Array(count)},{follicleIds:data.follicleIds.subarray(1)}])
    assert.throws(()=>encodeAsset({...data,...bad}),/Invalid|cannot contain/)
  const bytes=encodeAsset(data),header=new Uint32Array(bytes,0,5)
  for(const [i,v] of [[1,25],[2,479],[3,0xffffffff],[4,1],[4,2]]){
    const original=header[i]
    header[i]=v
    assert.throws(()=>decodeAsset(bytes),/Invalid/)
    header[i]=original
  }
  const padded=new Uint8Array(bytes.byteLength+1)
  padded.set(new Uint8Array(bytes))
  assert.throws(()=>decodeAsset(padded),/Invalid/)
  assert.throws(()=>decodeAsset(bytes.slice(0,-1)),/Invalid/)
  const views=decodeAsset(bytes)
  for(const [field,bad] of [['links',guides],['src',NaN],['fibers',Infinity],['fibers',-6]]){
    const a=views[field],last=a.at(-1)
    a[a.length-1]=bad
    assert.throws(()=>encodeAsset(views),/Invalid/)
    assert.throws(()=>decodeAsset(bytes),/Invalid/)
    a[a.length-1]=last
  }
})

test('only a finished custom recipe can use a strand asset or its optional height settings',()=>{
  const s=recipe(),base=asset()
  validateGroom(s,true)
  validateGroom({...s,endHeight:500,edgeHeight:1750,tipVariation:15},true)
  validateGroomAsset(s,base)
  assert.throws(()=>validateGroom(s,false))
  for(const bad of [{pending:true},{cut:'waves'},{strandOnly:1},{edgeHeight:1751},{endHeight:499},
    {endHeight:1200.5},{tipVariation:-1},{tipVariation:16},{tipVariation:.5},{strandOnly:false,edgeHeight:1400}])
    assert.throws(()=>validateGroom({...s,...bad},true))
  const mesh={positions:new Float32Array(9),indices:Uint32Array.of(0,1,2)}
  const legacy={...s,strandOnly:undefined}
  validateGroomAsset({...legacy,pending:true},mesh)
  validateGroomAsset({...legacy,pending:false},{...mesh,src:base.src})
  for(const [g,data] of [[s,null],[s,mesh],[legacy,base],[legacy,mesh],[{...s,pending:true},base],[settings(),base]])
    assert.throws(()=>validateGroomAsset(g,data))
})

test('neutral guides and followers are bit exact with default follow enabled and no synthetic fill',()=>{
  const base=asset(),s=recipe(),styled=style(base,s,roots(base.src))
  const rendered=children(base,styled,s)
  assert.deepEqual(styled.out,base.src)
  assert.deepEqual(rendered.out,base.fibers)
  assert.deepEqual(rendered.ids,base.links)
  assert.equal(rendered.inner,null)
  assert.equal(rendered.widths,undefined)
  const finish={...s,clump:12,frizz:7}
  const full=children(base,styled,finish),subset=children(base,styled,finish,100)
  assert.notEqual(full.out[stride-1],base.fibers[stride-1])
  for(let i=0;i<100;i++){
    const id=i*200
    assert.equal(subset.ids[i],base.links[id])
    assert.equal(subset.shade[i],full.shade[id])
    assert.deepEqual(subset.out.subarray(i*stride,(i+1)*stride),full.out.subarray(id*stride,(id+1)*stride))
  }
})

test('a grab moves only linked followers while each root follows its own scalp binding',()=>{
  const base=asset(),s=recipe(),guideRoots=roots(base.src)
  const before=base.fibers.slice()
  guideRoots[0]+=.002
  guideRoots[1]-=.00011
  base.fiberRoots=roots(base.fibers)
  // Guide root projection alone should produce no follower displacement.
  const projected=children(base,style(base,s,guideRoots),s)
  assert.ok(projected.out.every((x,i)=>Object.is(x,before[i])))
  base.fiberRoots[3]-=.004
  s.edits.push({op:'Grab',t:.65,delta:[.005,0,0],hits:[[0,1]]})
  const styled=style(base,s,guideRoots),rendered=children(base,styled,s)
  assert.deepEqual(roots(rendered.out),base.fiberRoots)
  for(let i=0;i<count;i++){
    const p=i*stride+15*3
    if(base.links[i]===0)assert.ok(rendered.out[p]-base.fibers[p]>.0049)
    else assert.equal(rendered.out[p],base.fibers[p])
  }
  assert.deepEqual(base.fibers,before)
})

test('scissors, lock input and motion use the retained source row even with repeated follicle IDs',()=>{
  const base=asset(true),s=recipe(),styled=style(base,s,roots(base.src))
  commitTrim(s,[[2,7.5]])
  validateGroom(s,true)
  for(const density of [count,count/2]){
    const rendered=children(base,styled,s,density)
    trimFibers(base,rendered,s)
    const row=2*density/count
    assert.equal(rendered.times[(row+1)*N-1],7.5)
    if(density===count)assert.equal(rendered.times[(row+2)*N-1],N-1)
    const input=lockInput(base,styled,rendered)
    assert.equal(input.keys[row],2)
    assert.equal(input.sourceLocks[row],base.renderLockId[2])
    assert.equal(input.ids[row],base.links[2])
  }
  const solver=simulate(styled,s)
  solver.step(0,12)
  assert.ok(solver.delta.every(Number.isFinite))
  assert.ok(solver.delta.some(x=>x!==0))
  assert.deepEqual(roots(solver.p),roots(base.src))
})
