import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {unzipSync,strFromU8} from 'fflate'
import {Color} from 'three'
import {settings,stride,N} from '../../src/hair-studio/curves.ts'
import {buildLocks} from '../../src/hair-studio/locks/build.ts'
import {gamePackage} from '../../src/hair-studio/locks/game.ts'
import {packageHair} from '../../src/hair-studio/locks/package.ts'
import {readPortrait} from '../../shipped/portrait-player.js'
import {portraitPrograms} from '../../src/hair-studio/locks/portrait-programs.ts'
import {portraitArchive} from '../../src/hair-studio/locks/portrait-bake.ts'
import {supportBytes} from '../../src/hair-studio/locks/support.ts'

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
const player=readFileSync(new URL('../../shipped/portrait-player.js',import.meta.url),'utf8')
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
