import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {unzipSync,strFromU8} from 'fflate'
import {Color,Group,PerspectiveCamera,Vector3} from 'three'
import {settings,stride,N} from '../../src/hair-studio/curves.js'
import {buildLocks} from '../../src/hair-studio/locks/build.js'
import {gamePackage} from '../../src/hair-studio/locks/game.js'
import {packageHair} from '../../src/hair-studio/locks/package.js'
import {readPortrait} from '../../src/hair-studio/locks/portrait-player.js'
import {loadPortrait} from '../../src/hair-studio/locks/portrait-viewer.js'
import {portraitPrograms} from '../../src/hair-studio/locks/portrait-programs.js'
import {portraitArchive} from '../../src/hair-studio/locks/portrait-bake.js'
import {supportBytes} from '../../src/hair-studio/locks/support.js'
import {viewDirections} from '../../src/hair-studio/locks/view-bins.js'

const count=96,ids=Uint16Array.from({length:count},(_,i)=>i%2)
const fibers={out:new Float32Array(count*stride),ids,cut:'custom',holds:Float32Array.of(.25,.25),
  zones:Uint8Array.of(2,2),keys:Uint32Array.from({length:count},(_,i)=>i),wispStart:2}
for(let i=0;i<count;i++)for(let j=0;j<N;j++){
  const t=j/(N-1),side=ids[i]?1:-1
  fibers.out.set([side*(.035+.055*Math.sin(t*2.1)+.004*Math.sin(i)),1.72-.24*t,
    .01+.002*(i>>1)+.005*Math.sin(t*9)],i*stride+j*3)
}
const look={hairColor:'#d6bc81',groom:{...settings('custom'),width:39,coverage:112,gloss:96,edits:[{op:'Tint',hits:[[0,1]]}]}}
const bake=buildLocks(fibers),locks=bake.clusters.groups.length
const stations=locks*N
const motion=[new Float32Array(4*stations),
  Float32Array.from({length:4*stations},(_,i)=>i%4?0:.012*(Math.floor(i/4)%N)/(N-1))]
const fan=motion.map((_,i)=>Uint8Array.from({length:stations},(_,s)=>s%N===N-1?i*96:0))
const support=motion.map((_,i)=>new Uint8Array(supportBytes).fill(i+1))
const player=readFileSync(new URL('../../src/hair-studio/locks/portrait-player.js',import.meta.url),'utf8')
const playerLicense=readFileSync(new URL('../../../../LICENSE',import.meta.url),'utf8')
const options={target:'console',player,playerLicense,motion,fan,support,scalp:new Uint8Array(160*96),loop:true,fps:25,clipName:'Turn'}
const files=unzipSync(await gamePackage(bake,fibers,look,'Bob',options))
const bytes=files['portrait.bin'],manifest=JSON.parse(strFromU8(files['manifest.json']))
const {a,m}=readPortrait(bytes,manifest)

test('console keeps the portable level plus usable native playback and the fitted optical data',()=>{
  assert.equal(manifest.version,2)
  assert.equal(manifest.target,'console')
  assert.deepEqual(manifest.levels.map(l=>l.id),['portrait','near','mid','crowd'])
  for(const level of manifest.levels)assert.equal(files[level.file].length,level.bytes)
  assert.equal(manifest.motion.frames,3)
  assert.equal(manifest.portrait.keys,2)
  assert.equal(manifest.portrait.hasSpread,true)
  assert.equal(manifest.portrait.garmentSupport,true)
  assert.equal(m.fibers,count)
  assert.equal(m.pose.stride+m.pose.fixed,stations)
  assert.deepEqual(m.tint,new Color(look.hairColor).toArray())
  assert.equal(m.coverage,1.12)
  assert.equal(m.finish[0],.0000021*39)
  assert.equal(m.finish[1],.96)
  assert.deepEqual(a.coverage0,bake.cards.atlas.coverage)
  assert.deepEqual(a.flow0,bake.cards.atlas.flow)
  assert.deepEqual(a.masks,bake.exposure.masks)
  const entry=a.poseIndex[N-1]
  assert(entry&1)
  assert.equal(a.poseData[8*((entry>>>1)+m.pose.stride)+3]&255,96)
  const code=strFromU8(files['portrait-player.js'])
  assert.equal(strFromU8(files['LICENSE.txt']),playerLicense)
  assert.equal(code,player+'\nexport const loadPortrait=createPortraitLoader('+JSON.stringify(portraitPrograms)+')\n')
  assert.doesNotMatch(code,/createLockSolver|new Worker\(|import\(/)
  for(const f of ['portrait.hlsl','portrait.glsl']){
    assert.match(strFromU8(files[f]),/UHP_WRITE_PALETTE/)
    assert.match(strFromU8(files[f]),/UHP_READ_PALETTE/)
  }
  for(const v of ['cardVertex','detailVertex','shadowVertex']){
    assert.match(portraitPrograms[v],/sampler2DArray supportAtlas/)
    assert.doesNotMatch(portraitPrograms[v],/\b(supportA|supportB)\b/)
  }
})

test('actors share the resident clip and maps, with independent time, light, render lists and cleanup',async()=>{
  const clips=await loadPortrait(bytes,manifest)
  const x=clips.create(),y=clips.create(),socket=new Group()
  socket.add(x.root,y.root)
  const u=x.root.children[0].material.uniforms,w=y.root.children[0].material.uniforms
  for(const name of ['coverageMap','poseData','poseIndex','supportAtlas','detailPath','skinRadius'])
    assert.equal(u[name].value,w[name].value,name)
  for(const name of ['represented','drawList','supportTiles','sun'])assert.notEqual(u[name].value,w[name].value)
  const tex=u.supportAtlas.value
  assert.deepEqual([tex.image.width,tex.image.height,tex.image.depth],[81,97,2])
  assert.equal(tex.image.data[supportBytes],2)
  let released=0
  tex.addEventListener('dispose',()=>released++)
  const version=tex.version
  x.setTime(-.01)
  assert.equal(u.poseKey.value,1.75)
  assert.equal(u.supportMix.value,.75)
  assert.deepEqual(u.supportTiles.value.toArray(),[0,1,0,0])
  x.setTime(.09)
  assert.equal(u.poseKey.value,.25)
  assert.equal(w.poseKey.value,0)
  assert.deepEqual(u.supportTiles.value.toArray(),[0,0,0,1])
  assert.equal(tex.version,version)
  x.setLight(new Vector3(0,3,0),.88)
  assert.deepEqual(u.sun.value.toArray(),[0,1,0])
  assert.equal(u.power.value,.88)
  assert.equal(w.power.value,1)
  assert.throws(()=>x.setTime(Infinity),/time/)
  assert.throws(()=>x.setTime(Number.MAX_VALUE),/time/)
  assert.throws(()=>x.setLight(new Vector3()),/light/)
  x.dispose()
  assert.equal(released,0)
  assert.equal(socket.children.length,1)
  y.setTime(.04)
  y.dispose()
  assert.equal(socket.children.length,0)
  clips.dispose()
  clips.dispose()
  assert.equal(released,1)
  assert.throws(()=>clips.create(),/disposed/)
})

test('static camera playback only changes time and views stay inside the baked section capacity',async()=>{
  const clips=await loadPortrait(bytes,manifest),actor=clips.create()
  const [core,,fine]=actor.root.children,u=core.material.uniforms
  const camera=new PerspectiveCamera(),renderer={getCurrentViewport:v=>v.set(0,0,1280,720)}
  const look=(x,y,z)=>{
    camera.position.set(x,y,z)
    camera.lookAt(0,0,0)
    camera.updateMatrixWorld()
    core.onBeforeRender(renderer,null,camera)
    core.onAfterRender()
    assert(fine.geometry.instanceCount<=m.drawCapacity)
    assert.equal(core.geometry.drawRange.count,core.geometry.index.count)
    return [core.geometry.index.version,u.drawList.value.version,u.represented.value.version]
  }
  const versions=look(0,0,1)
  assert(fine.geometry.instanceCount>0)
  assert.equal(u.viewportHeight.value,720)
  actor.setTime(.023)
  assert.deepEqual(look(0,0,1),versions)
  const dirs=viewDirections()
  for(let j=0;j<dirs.length;j+=3)look(dirs[j],dirs[j+1],dirs[j+2])
  for(let j=0;j<147;j++)look(Math.cos(.2*j),Math.sin(.11*j),Math.sin(.2*j))
  assert(u.drawList.value.version>versions[1])
  actor.dispose()
  clips.dispose()
})

function packet(opts){
  const {files,info}=portraitArchive(bake,fibers,look,opts)
  const frames=opts.motion.length+Number(opts.loop)
  return [files['portrait.bin'],{...manifest,portrait:info,motion:{...manifest.motion,frames,
    duration:(frames-1)/opts.fps,loop:opts.loop}}]
}
test('one-shot playback clamps at the last key and the sample works without a moving contact field',async()=>{
  const clips=await loadPortrait(...packet({...options,loop:false,support:undefined,scalp:undefined,fan:undefined}))
  const actor=clips.create(),u=actor.root.children[0].material.uniforms
  actor.setTime(-.2)
  assert.equal(u.poseKey.value,0)
  actor.setTime(99)
  assert.equal(u.poseKey.value,1)
  assert.equal(u.checkSupport.value,false)
  assert.equal(u.checkScalp.value,false)
  assert.equal(u.supportAtlas.value.image.depth,1)
  actor.dispose()
  clips.dispose()
})

test('contact clips over 256 keys use consecutive sheet rows across layer boundaries and the loop seam',async()=>{
  const keys=257
  const clips=await loadPortrait(...packet({...options,motion:Array(keys).fill(motion[0]),
    support:Array(keys).fill(support[1]),fan:undefined}))
  const actor=clips.create(),u=actor.root.children[0].material.uniforms
  assert.equal(u.supportAtlas.value.image.height,194)
  assert.equal(u.supportAtlas.value.image.depth,129)
  actor.setTime(1.5/25)
  assert.deepEqual(u.supportTiles.value.toArray(),[97,0,0,1])
  actor.setTime(256.5/25)
  assert.deepEqual(u.supportTiles.value.toArray(),[0,128,0,0])
  assert.equal(u.supportAtlas.value.image.data[256*supportBytes],2)
  actor.dispose()
  clips.dispose()
})

test('packet reader supports unaligned byte views and rejects mismatched or corrupt GPU data',()=>{
  const start=(8+new DataView(bytes.buffer,bytes.byteOffset).getUint32(4,true)+3)&~3
  const copy=Buffer.alloc(bytes.length+1).subarray(1)
  copy.set(bytes)
  assert.deepEqual(readPortrait(copy,manifest).a.poseIndex,a.poseIndex)
  assert.throws(()=>readPortrait(bytes.slice(4),manifest),/header/)
  assert.throws(()=>readPortrait(bytes.subarray(0,bytes.length-4),manifest),/version/)
  assert.throws(()=>readPortrait(bytes,{...manifest,source:{fibers:1,locks}}),/manifest/)
  assert.throws(()=>readPortrait(bytes,{...manifest,motion:{...manifest.motion,loop:false}}),/clip/)
  for(const [name,idx,value,msg] of [['poseIndex',0,0xffffffff,/station/],['poseData',3,0,/rotation/],
    ['orders',1,a.orders[0],/draw order/],['ranges',1,0,/ranges/],['indices',0,m.vertices,/geometry/],
    ['path',3,N,/rail/],['info',0,locks,/binding/],['info',1,NaN,/info/],['cells',0,66,/sections/]]){
    const bad=bytes.slice()
    new a[name].constructor(bad.buffer,start+m.layout[name].offset,a[name].length)[idx]=value
    assert.throws(()=>readPortrait(bad,manifest),msg)
  }
})

test('Dynamic only refuses to substitute a shake and rejects a different fitted style before packing',async()=>{
  const studio={view:{},locks:bake,ensureLocks:async()=>bake}
  const ctx={stage:{figure:{studio}},s:{look},motion:{gameHairClip:async()=>null}}
  const run=params=>packageHair(ctx,'test',null,null,params)
  await assert.rejects(run({target:'bad'}),/target/)
  await assert.rejects(run({animation:'bad'}),/animation/)
  await assert.rejects(run({animation:'dynamic',target:'console'}),/Dynamic/)
  ctx.motion.gameHairClip=async()=>{studio.view={};return options}
  await assert.rejects(run({animation:'dynamic',target:'console'}),/hair changed/)
  assert.throws(()=>portraitArchive(bake,fibers,look,{...options,support:support.slice(1)}),/support clip/)
})
