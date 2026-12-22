import test from 'node:test'
import assert from 'node:assert/strict'
import {unzipSync,strToU8,strFromU8} from 'fflate'
import {N,stride,preset,style,settings,children} from '../../src/hair-studio/curves.ts'
import {readStyle} from '../../src/hair-studio/bake.ts'
import {clusterLocks} from '../../src/hair-studio/locks/cluster.ts'
import {buildFrames,localOffset,worldPoint} from '../../src/hair-studio/locks/frames.ts'
import {buildCards} from '../../src/hair-studio/locks/cards.ts'
import {bakeOptics} from '../../src/hair-studio/locks/optics.ts'
import {runtimeZip} from '../../src/hair-studio/locks/runtime.ts'

const bytes=a=>new Uint8Array(a.buffer,a.byteOffset,a.byteLength)
const types={u8:Uint8Array,i8:Int8Array,u16:Uint16Array,u32:Uint32Array,i32:Int32Array,f32:Float32Array}
function fixture(){
  const count=63,cut='cascade',base=preset(cut)
  const groom={...settings(cut),density:count,edits:[{op:'Tint',hits:[[0,.75]],t:.5,delta:[0,0,0]}]}
  const styled=style(base,groom,base.src.filter((_,i)=>i%stride<3))
  // Nonzero offsets with sentinel bytes before and after the exported views.
  const keys=Uint32Array.from({length:count+2},(_,i)=>i*7).subarray(1,-1)
  const fibers={...children(base,styled,groom),keys,holds:styled.holds,zones:styled.zones,
    sourceLocks:Int32Array.from(keys,k=>k-20),cut}
  const clusters=clusterLocks(fibers),frames=buildFrames(fibers,clusters)
  const {parent,parentCount,parentRepresentatives}=clusters
  const rig={frames,parent,parentCount,parentRepresentatives}
  const cards=buildCards(fibers,clusters,frames,{size:256})
  const optics=bakeOptics(fibers,clusters,frames)
  const fiberLocks=new Uint16Array(count)
  clusters.groups.forEach((members,g)=>members.forEach(i=>fiberLocks[i]=g))
  const recipe={version:1,groom,samples:N,color:'#b7986b'}
  const files={'style.json':strToU8(JSON.stringify(recipe)),'rest.f32':bytes(styled.out),
    'links.u16':bytes(fibers.ids),'hold.f32':bytes(styled.holds),'fibers.f32':bytes(fibers.out),
    'extra.bin':Uint8Array.of(0,4,5,99).subarray(1,-1)}
  return {files,bake:{rig,cards,optics,fiberLocks,clusters},fibers}
}
const {files,bake,fibers}=fixture()

test('Runtime archive retains legacy files and round trips hierarchy, station frames, strips and mip bytes',async()=>{
  const original=structuredClone({files,bake,fibers})
  const scalp={data:Uint8Array.of(3,8,9,0,5,4),w:3,h:2,project(){}}
  const zip=await runtimeZip(files,bake,fibers,{scalp})
  const archive=unzipSync(zip)
  assert.deepEqual({files,bake,fibers},original)
  for(const name in files)assert.deepEqual(archive[name],files[name])
  assert.deepEqual(readStyle(zip).groom,JSON.parse(strFromU8(files['style.json'])).groom)
  const m=JSON.parse(strFromU8(archive['locks/manifest.json']))
  assert.equal(m.schema,'exhuman.hair.locks')
  assert.equal(m.version,1)
  assert.equal(m.exposure,undefined)
  assert.ok(m.arrays.detailOrder)
  assert.equal(m.counts.stations,N)
  assert.deepEqual(m.strips,bake.cards.cards)
  assert.deepEqual(m.kinds,bake.rig.frames.kinds)
  assert.match(strFromU8(archive[m.binding.shader]),/vec3 lockOffset/)
  const arrays={}
  for(const [name,{type,file,shape,byteLength}] of Object.entries(m.arrays)){
    const data=archive[file]
    assert.equal(data.length,byteLength)
    const view=new types[type](data.slice().buffer)
    assert.equal(view.length,shape.reduce((a,b)=>a*b,1))
    arrays[name]=view
  }
  const frames={}
  for(const [name,value] of Object.entries(bake.rig.frames)){
    if(name==='kinds')continue
    assert.deepEqual(frames[name]=arrays['frames.'+name],value)
  }
  for(const key of ['parent','parentRepresentatives','seams','representatives'])assert.deepEqual(arrays[key],bake.clusters[key])
  for(const key of ['keys','shade','sourceLocks'])assert.deepEqual(arrays[key],fibers[key])
  assert.deepEqual(arrays.fiberLocks,bake.fiberLocks)
  assert.deepEqual(arrays.visibility,bake.optics.visibility)
  assert.deepEqual(arrays.sheen,bake.optics.sheen)
  assert.deepEqual(arrays[m.scalp.array],scalp.data)
  assert.deepEqual(m.arrays.scalp.shape,[2,3])
  assert.equal(arrays.guideDye[0],.75)
  const cards=bake.cards
  for(const key of ['indices','positions','uv','stations','lockIds'])assert.deepEqual(arrays['cards.'+key],cards[key])
  const atlas=[cards.atlas,...cards.atlas.mips]
  assert.ok(atlas.length>1)
  assert.equal(m.textures.mipMax,atlas.length-1)
  for(const [i,level] of m.textures.levels.entries()){
    assert.equal(level.size,atlas[i].size)
    for(const key of ['coverage','flow'])assert.deepEqual(arrays[level[key]],atlas[i][key])
  }
  // Invert the station bindings and reconstruct both representations.
  function reconstruct(xyz,v,s){
    const q=localOffset(frames,s,xyz,v*3)
    const result=worldPoint(frames,s,q)
    for(let j=0;j<3;j++)assert.ok(Math.abs(result[j]-xyz[3*v+j])<1e-6)
  }
  for(let v=0;v<m.counts.vertices;v++)reconstruct(arrays['cards.positions'],v,
    N*arrays['cards.lockIds'][v]+arrays['cards.stations'][v])
  const out=new Float32Array(archive[m.legacy.fibers].slice().buffer)
  for(let i=0;i<m.counts.fibers;i++)for(let j=0;j<N;j++)reconstruct(out,i*N+j,arrays.fiberLocks[i]*N+j)
})

test('Runtime includes packed sheen only for bakes that supply the station map',async()=>{
  const count=bake.rig.parent.length*N*4
  const sheen=Uint8Array.from({length:count+2},(_,i)=>i*37).subarray(1,-1)
  sheen.set([128,128,255,0])
  const pack=optics=>runtimeZip(files,{...bake,optics},fibers)
  const zip=await pack({...bake.optics,sheen})
  const archive=unzipSync(zip),m=JSON.parse(strFromU8(archive['locks/manifest.json']))
  assert.equal(m.version,1)
  assert.equal(m.textures.format,'RGBA8_UNORM')
  assert.deepEqual(m.arrays.sheen,{file:'locks/sheen.u8',type:'u8',shape:[m.counts.locks,N,4],byteLength:count})
  assert.deepEqual(m.textures.sheen,['128/255 + tangentN','128/255 + tangentB','coherence','ambient reach'])
  assert.deepEqual(archive[m.arrays.sheen.file],sheen)
  const shader=strFromU8(archive[m.binding.shader])
  assert.match(shader,/vec3 hairSheenTangent\(/)
  assert.match(shader,/float hairSheenVisibility\(/)
  assert.deepEqual(readStyle(zip).groom,JSON.parse(strFromU8(files['style.json'])).groom)
  const legacy={visibility:bake.optics.visibility}
  const old=unzipSync(await pack(legacy)),v1=JSON.parse(strFromU8(old['locks/manifest.json']))
  assert.equal(v1.arrays.sheen,undefined)
  assert.equal(v1.textures.sheen,undefined)
  assert.equal(old['locks/sheen.u8'],undefined)
  assert.deepEqual(old[v1.arrays.visibility.file],legacy.visibility)
  await assert.rejects(pack({...legacy,sheen:sheen.subarray(1)}),/Invalid Runtime array sheen/)
  await assert.rejects(pack({...legacy,sheen:new Int8Array(count)}),/Invalid Runtime array sheen/)
})

test('Runtime preserves angular exposure sections across word and view boundaries',async()=>{
  const directions=new Float32Array(66*3)
  let k=0
  for(let x=-4;x<=4;x++)for(let y=-4;y<=4;y++)for(let z=-4;z<=4;z++){
    if(Math.abs(x)+Math.abs(y)+Math.abs(z)!==4)continue
    const r=Math.hypot(x,y,z)
    directions.set([x/r,y/r,z/r],k)
    k+=3
  }
  // 63 fibers leave six padding bits in every view, including the last.
  const masks=new Uint32Array(66*12+2).subarray(1,-1)
  masks[0]=0x80000000
  masks[1]=1
  masks[12]=1
  masks[masks.length-1]=1<<25
  const exposure={resolution:4,blockSize:4,blocksPerFiber:6,directions,masks}
  const original=structuredClone(exposure)
  const zip=await runtimeZip(files,{...bake,exposure},fibers)
  assert.deepEqual(exposure,original)
  const archive=unzipSync(zip),m=JSON.parse(strFromU8(archive['locks/manifest.json']))
  const e=m.exposure
  assert.equal(m.version,1)
  assert.equal(e.version,1)
  assert.equal(e.resolution,4)
  assert.equal(e.blockSize,4)
  assert.equal(e.blocksPerFiber,6)
  assert.equal(e.wordsPerView,12)
  assert.equal(e.viewCount,66)
  assert.deepEqual(m.arrays[e.directions].shape,[66,3])
  assert.deepEqual(m.arrays[e.masks].shape,[66,12])
  assert.deepEqual(archive[m.arrays[e.directions].file],bytes(directions))
  const data=archive[m.arrays[e.masks].file]
  assert.deepEqual(data,bytes(masks))
  const words=new Uint32Array(data.slice().buffer)
  function keep(view,id,section){
    const bit=id*e.blocksPerFiber+section
    return (words[view*e.wordsPerView+(bit>>>5)]>>>(bit&31))&1
  }
  assert.equal(keep(0,5,1),1)
  assert.equal(keep(0,5,2),1)
  assert.equal(keep(0,0,0),0)
  assert.equal(keep(1,0,0),1)
  assert.equal(keep(65,62,5),1)
  assert.equal(Math.min(6*e.blockSize,m.counts.stations-1),23)
  assert.ok(m.arrays.detailOrder)
  assert.deepEqual(readStyle(zip).groom,JSON.parse(strFromU8(files['style.json'])).groom)
  const invalid=fields=>runtimeZip(files,{...bake,exposure:{...exposure,...fields}},fibers)
  await assert.rejects(invalid({blocksPerFiber:5}),/exposure layout/)
  await assert.rejects(invalid({masks:masks.subarray(1)}),/exposure.masks/)
  await assert.rejects(invalid({directions:new Float32Array(198)}),/exposure direction/)
})

test('Runtime refuses stale fitted data, invalid indices and missing bindings',async()=>{
  const other=fibers.out.slice()
  other[bake.clusters.representatives[0]*stride]+=.005
  await assert.rejects(runtimeZip(files,bake,{...fibers,out:other}),/no longer match/)
  await assert.rejects(runtimeZip({...files,'fibers.f32':bytes(other)},bake,{...fibers,out:other}),/settled fibers/)
  await assert.rejects(runtimeZip(files,{...bake,fiberLocks:new Uint16Array(fibers.ids.length).fill(65535)},fibers),/hierarchy/)
  await assert.rejects(runtimeZip(files,bake,{...fibers,keys:undefined}),/keys/)
  await assert.rejects(runtimeZip({...files,'locks/manifest.json':new Uint8Array()},bake,fibers),/Invalid Runtime file/)
})

test('Runtime aborts before dispatch and terminates an in-flight worker without transferring live arrays',async t=>{
  const canceled=AbortSignal.abort()
  await assert.rejects(runtimeZip(files,bake,fibers,{signal:canceled}),{name:'AbortError'})
  const original=globalThis.Worker
  t.after(()=>{if(original)globalThis.Worker=original;else delete globalThis.Worker})
  let submitted=false,stopped=false
  globalThis.Worker=class{
    postMessage(job,transfers){assert.equal(transfers,undefined);submitted=true}
    terminate(){stopped=true}
  }
  const controller=new AbortController()
  const task=runtimeZip(files,bake,fibers,{signal:controller.signal})
  controller.abort()
  await assert.rejects(task,{name:'AbortError'})
  assert.ok(submitted&&stopped)
})
