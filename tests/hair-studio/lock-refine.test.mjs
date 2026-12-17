import test from 'node:test'
import assert from 'node:assert/strict'
import {Group,SphereGeometry} from 'three'
import {strToU8,zipSync} from 'fflate'
import {N,stride,guides,settings,style,children,validateGroom,accentMask} from '../../src/hair-studio/curves.js'
import {setRefinement,refinementRows} from '../../src/hair-studio/lock-refine.js'
import {setGuideWidth} from '../../src/hair-studio/guide-width.js'
import {commitTrim,trimFibers} from '../../src/hair-studio/trim.js'
import {strands} from '../../src/hair-studio/render.js'
import {hairStudio} from '../../src/hair-studio/index.js'
import {followerContacts} from '../../src/hair-studio/follower-contact.js'
import {lockInput} from '../../src/hair-studio/locks/session.js'
import {encodeAsset,decodeAsset,fitDefaults} from '../../src/hair-studio/import.js'
import {readStyle} from '../../src/hair-studio/bake.js'
import {previewHairKey} from '../../src/motion/preview-store.js'

// Straight synthetic guides. The followers have their own root positions,
// varying lengths, and non-unique source labels as allowed by HAI5.
function fixture(count=8,n=2){
  const src=new Float32Array(n*stride),fibers=new Float32Array(count*stride)
  const links=new Uint16Array(count),follicleIds=new Uint32Array(count)
  const guideLockId=Int32Array.from({length:n},(_,i)=>i-1)
  for(let i=0;i<n;i++)for(let j=0;j<N;j++)src.set([i*.0002,1.7-j*.005,0],i*stride+j*3)
  for(let i=0;i<count;i++){
    const id=links[i]=i%n
    for(let j=0;j<N;j++)fibers.set([src[id*stride]+.008,1.7-j*(.006+.0001*(i%5)),0],i*stride+j*3)
  }
  const base={strandOnly:true,src,fibers,links,follicleIds,guideLockId,renderLockId:Int32Array.from(links,g=>guideLockId[g])}
  const groom={...settings('custom'),strandOnly:true,pending:false,fit:{...fitDefaults},density:count,clump:0,frizz:0}
  return {base,groom}
}
function fit(base,groom,count=groom.density){
  const styled=style(base,groom,base.src.filter((_,i)=>i%stride<3))
  const fibers=children(base,styled,groom,count)
  trimFibers(base,fibers,groom)
  return {styled,fibers}
}
const path=(array,i)=>array.subarray(i*stride,(i+1)*stride)

test('mixed guide values survive editing one field and clearing the last row restores the motion key',async()=>{
  const {groom}=fixture()
  groom.edits.push({op:'Tint',hits:[[0,.75]],t:0,delta:[0,0,0]})
  const key=()=>previewHairKey({groom:{settings:groom},model:{head:{anchor:new Float32Array(3)}}},'body')
  const base=await key(),before=structuredClone(groom),tint=accentMask(groom)
  setRefinement(groom,[],[100,10,20])
  setRefinement(groom,new Set(),[100,10,20])
  assert.deepEqual(groom,before)
  setRefinement(groom,new Set([1]),[-60,40,25])
  const previous=refinementRows(groom)
  setRefinement(groom,[0,1],[null,75,null])
  assert.deepEqual(previous,[[1,-60,40,25]])
  assert.deepEqual(refinementRows(groom),[[0,0,75,0],[1,-60,75,25]])
  assert.deepEqual(accentMask(groom),tint)
  assert.notEqual(await key(),base)
  setRefinement(groom,[0],[0,0,0])
  assert.deepEqual(refinementRows(groom),[[1,-60,75,25]])
  setRefinement(groom,[1],[0,0,0])
  assert.deepEqual(groom,before)
  assert.equal(await key(),base)
})

test('malformed refinement tables are rejected before editing',()=>{
  const valid=[0,-100,100,30],groom=settings(),edit=locks=>({op:'Refine',locks})
  for(const locks of [[],{},undefined,[null],[valid,valid],[[0,2,3]],[[0,1,1,2,3]],[[guides,0,0,0]],
    [[-1,0,0,0]],[[.5,0,0,0]],[[0,101,0,0]],[[0,-101,0,0]],[[0,0,-1,0]],[[0,0,101,0]],
    [[0,0,0,31]],[[0,0,0,-1]],[[0,NaN,0,0]],[[0,0,,0]]])
    assert.throws(()=>validateGroom({...groom,edits:[edit(locks)]},false))
  assert.throws(()=>validateGroom({...groom,edits:[edit([valid]),edit([valid])]},false))
  validateGroom({...groom,edits:[edit([valid,[guides-1,100,0,0]])]},false)
})

test('gather and spread preserve root bindings, individual lengths along a straight guide, and every other group',()=>{
  const {base,groom}=fixture()
  base.fiberRoots=base.fibers.filter((_,i)=>i%stride<3)
  base.fiberRoots[0]+=.0015
  const before=structuredClone(base),original=fit(base,groom)
  for(const amount of [-100,100]){
    setRefinement(groom,[0],[amount,0,0])
    const {styled,fibers}=fit(base,groom)
    assert.deepEqual(styled,original.styled)
    assert.deepEqual(fibers.ids,original.fibers.ids)
    assert.equal(fibers.times,undefined)
    for(let i=0;i<groom.density;i++){
      const p=path(fibers.out,i),q=path(original.fibers.out,i)
      assert.deepEqual(p.subarray(0,3),q.subarray(0,3))
      if(base.links[i]===1)assert.deepEqual(p,q)
      else{
        assert.ok(amount<0?p.at(-3)>q.at(-3):p.at(-3)<q.at(-3))
        for(let j=1;j<N;j++)assert.equal(p[3*j+1],q[3*j+1])
      }
    }
  }
  setRefinement(groom,[0],[0,0,0])
  assert.deepEqual(fit(base,groom),original)
  assert.deepEqual(base,before)
})

test('a missing guide tangent never drags a follower along its length',()=>{
  const {base,groom}=fixture()
  for(let j=0;j<N;j++)base.src[3*j+1]=1.7
  const original=fit(base,groom)
  setRefinement(groom,[0],[100,0,0])
  assert.deepEqual(fit(base,groom),original)
})

test('softening relaxes a kink and pins the ends without redistributing straight or degenerate spans',()=>{
  const {base,groom}=fixture()
  const p=path(base.fibers,0),q=path(base.fibers,2)
  p[11*3+2]=.011
  q[7*3+1]=q[6*3+1]
  q[9*3+1]+=0.004
  setRefinement(groom,[0],[0,100,0])
  const {fibers}=fit(base,groom),out=path(fibers.out,0)
  assert.ok(out[11*3+2]<p[11*3+2]*.65&&out[11*3+2]>0)
  assert.deepEqual(out.subarray(0,3),p.subarray(0,3))
  assert.deepEqual(out.slice(-3),p.slice(-3))
  assert.deepEqual(path(fibers.out,2),q)
  assert.ok(fibers.out.every(Number.isFinite))
})

test('stagger follows the retained source row at lower density and never regrows a scissor cut',()=>{
  const {base,groom}=fixture()
  setRefinement(groom,[0],[0,0,30])
  commitTrim(groom,[[2,7.5],[4,22.9]])
  const cuts=structuredClone(groom.edits)
  const full=fit(base,groom),half=fit(base,groom,4)
  const input=lockInput(base,half.styled,half.fibers)
  assert.deepEqual([...input.keys],[0,2,4,6])
  assert.deepEqual([...input.sourceLocks],[-1,-1,-1,-1])
  for(let i=0;i<4;i++){
    const end=half.fibers.times[i*N+N-1]
    assert.ok(i===1?end===7.5:end>.79*(N-1)&&end<22.9)
    assert.equal(end,full.fibers.times[2*i*N+N-1])
    assert.deepEqual(path(full.fibers.out,2*i),path(half.fibers.out,i))
    assert.deepEqual(path(full.fibers.out,2*i+1),path(base.fibers,2*i+1))
  }
  assert.notEqual(half.fibers.times[N-1],half.fibers.times[4*N-1])
  assert.deepEqual(groom.edits,cuts)
})

test('stagger preserves uneven widths, interpolation times and at least 80% of even the shortest curves',()=>{
  const {base,groom}=fixture()
  setRefinement(groom,[0],[0,0,30])
  const out=base.fibers.slice(),widths=Uint8Array.from({length:N*groom.density},(_,i)=>245-i%N*10)
  for(let j=0;j<N;j++){
    out[3*j+1]=1.7-.00001*j*j
    out[2*stride+3*j+1]=1.7
  }
  const before=out.slice(),fibers={out,widths,ids:base.links}
  trimFibers(base,fibers,groom)
  const length=before[1]-before[stride-2],lengthAfter=out[1]-out[stride-2]
  assert.ok(lengthAfter<length&&lengthAfter>=.8*length)
  assert.deepEqual(path(out,2),path(before,2))
  for(let j=0;j<N;j++){
    const t=fibers.times[j],k=Math.floor(t),a=before[3*k+1],b=before[3*k+4]
    assert.ok(!j||t>fibers.times[j-1])
    assert.ok(Math.abs(out[j*3+1]-(a+(t-k)*(b-a)))<2e-7)
    assert.ok(Math.abs(widths[j]-(245-10*t))<=.501)
  }
})

test('ribbons, detailed strands and motion contacts sample the same shortened tips',()=>{
  const {base,groom}=fixture(4)
  base.widths=Uint8Array.from({length:4*N},(_,i)=>250-i%N*9)
  setRefinement(groom,[0],[65,35,20])
  commitTrim(groom,[[2,10.3]])
  const {styled,fibers}=fit(base,groom)
  const {out,times,widths}=fibers
  for(const strandDetail of [false,true]){
    const s={...groom,strandDetail},view=strands(base,styled,s,null,fibers)
    try{
      view.update({groom:s,hairColor:'#673820'})
      const {geometry,material:{uniforms:u}}=view.mesh
      const {position,strand}=geometry.attributes
      for(let i=N-1;i<times.length;i+=N){
        const xyz=strandDetail?u.fiberPath.value.image.data.slice(4*i,4*i+3):
          Float32Array.of(position.getX(2*i),position.getY(2*i),position.getZ(2*i))
        assert.deepEqual(xyz,out.subarray(3*i,3*i+3))
        const shape=u.fiberShape?.value?.image.data
        assert.equal(strandDetail?shape[2*i]:strand.getY(2*i),times[i])
        assert.equal(strandDetail?shape[2*i+1]:strand.getZ(2*i+1),Math.fround(widths[i]/255))
      }
    }finally{view.dispose()}
  }
  const motion=new Float32Array(2*N*4),tips=[]
  for(let j=0;j<2*N;j++)motion.set([.001*j,-.3,0,0],4*j)
  followerContacts(fibers,motion,{project(p,k){if(k===stride-3)tips.push(p[k]);return false}})
  assert.equal(tips.length,4)
  for(let i=0;i<tips.length;i++){
    const k=(i+1)*N-1
    assert.ok(Math.abs(tips[i]-out[3*k]-.001*(fibers.ids[i]*N+times[k]))<1e-7)
  }
})

test('a synthetic HAI5 style reopens with the same strand paths, links, trims and untouched source bytes',()=>{
  const {base,groom}=fixture(20000,guides)
  setRefinement(groom,[0,4,73,479],[70,85,25])
  setGuideWidth(groom,[0,4,73,479],175)
  commitTrim(groom,[[0,12.5],[73,21.7]])
  const source=new Uint8Array(encodeAsset(base))
  const archive=zipSync({'style.json':strToU8(JSON.stringify({version:1,color:'#765432',groom})),'wig.bin':source},{level:0})
  const {asset,groom:loaded}=readStyle(archive)
  assert.deepEqual(loaded.guideWidths,groom.guideWidths)
  const first=fit(base,groom),second=fit(decodeAsset(asset),loaded)
  assert.deepEqual(first,second)
  assert.deepEqual(first.fibers.ids,base.links)
  assert.deepEqual(new Uint8Array(encodeAsset(base)),source)
})

test('the studio rebuilds the fitted view once and bakes the edited edge after a height cut',async()=>{
  const {base,groom}=fixture(20000,guides)
  Object.assign(groom,{density:1000,renderMode:'strands',strandDetail:true,endHeight:1600})
  const scalp=new SphereGeometry(.09,32,24).translate(0,1.61,.01)
  const body={anchor:scalp.attributes.position.array,triangles:scalp.index.array}
  const model={head:{anchor:body.anchor,scale:1},positions:body.anchor,rest:{}}
  const studio=hairStudio(body,new Group()),source=encodeAsset(base)
  const key=()=>previewHairKey({groom:studio.bakeInput(model,groom),model},'body')
  try{
    studio.attach('synthetic',source)
    studio.update(model,{groom,hair:'studio',hairColor:'#765432'})
    const preview=studio.view,first=preview.fibers,original=await key()
    assert.ok(first.out.every(Number.isFinite))
    setGuideWidth(groom,[0],175)
    studio.refresh()
    assert.equal(studio.view,preview)
    assert.equal(preview.mesh.material.uniforms.rootLengths.value.image.data[guides],1.75)
    assert.equal(await key(),original)
    setRefinement(groom,[0],[85,40,15])
    studio.refresh()
    const view=studio.view,{fibers}=studio.bakeInput(model,groom)
    assert.equal(fibers.out,view.fibers.out)
    assert.equal(fibers.times,view.fibers.times)
    assert.ok(fibers.out[stride-2]>first.out[stride-2])
    assert.notEqual(await key(),original)
    groom.tipFullness=50
    studio.refresh()
    assert.equal(studio.view,view)
    setRefinement(groom,[0],[0,0,0])
    setGuideWidth(groom,[0],100)
    studio.refresh()
    assert.deepEqual(studio.view.fibers,first)
    assert.equal(await key(),original)
    assert.deepEqual(encodeAsset(studio.asset),source)
  }finally{studio.dispose();scalp.dispose()}
})
