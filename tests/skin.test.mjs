import test from 'node:test'
import assert from 'node:assert/strict'
import {DataUtils} from 'three'
import {readFileSync,mkdtempSync,mkdirSync,rmSync} from 'node:fs'
import {resolveAsset} from '../services/epic-paths.mjs'
import {execFileSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {skinControls,skinDefaults,readSkin,applyFinish,tones} from '../src/skin/parameters.js'
import {spectralGain} from '../src/skin/spectrum.js'
import {diffusionMap} from '../src/skin/diffusion.js'
import {skinMaterial} from '../src/skin/material.js'
import {complexionUniforms} from '../src/portrait/complexion.js'
import {project} from '../src/app/models.js'
import {bundle,readProject} from '../src/app/storage.js'

test('skin controls have distinct IDs, finite bounds, and legacy fallback values',()=>{
  assert.equal(Object.keys(skinDefaults).length,skinControls.length)
  assert.deepEqual(readSkin({}),skinDefaults)
  for(const c of skinControls){
    assert.ok(c.min<=c.default&&c.default<=c.max&&c.max>c.min&&c.step>0)
    assert.equal(readSkin({[c.id]:Infinity})[c.id],c.default)
    assert.equal(readSkin({[c.id]:c.min-10})[c.id],c.min)
    assert.equal(readSkin({[c.id]:c.max+10})[c.id],c.max)
  }
})
test('relative absorption preserves swatches and increased melanin attenuates red',()=>{
  for(const hex of tones){
    const red=(parseInt(hex.slice(1,3),16)/255)**2.2
    assert.deepEqual(spectralGain(skinDefaults,red),[1,1,1])
    let previous=Infinity
    for(let m=-100;m<=100;m+=5){
      const values=spectralGain({...skinDefaults,skinMelanin:m},red)
      assert.ok(values.every(x=>Number.isFinite(x)&&x>0))
      assert.ok(values[0]<previous)
      previous=values[0]
    }
  }
})
test('curved terminators spread most in red, flat Lambert stays unchanged',()=>{
  const a=diffusionMap(),b=diffusionMap()
  assert.equal(a.image.data,b.image.data)
  assert.notEqual(a,b)
  const delta=(row,x)=>Array.from(a.image.data.slice(4*(row*129+x),4*(row*129+x)+3),v=>DataUtils.fromHalfFloat(v))
  for(let i=0;i<129;i++)assert.ok(delta(0,i).every(x=>x===0))
  const [r,g,blue]=delta(35,64)
  assert.ok(r>g&&g>blue&&blue>0)
  assert.ok(delta(35,128).every(x=>x<0))
  a.dispose();b.dispose()
})
test('bind-pose optics cover every vertex and include both thin and thick regions',()=>{
  for(const [id,count] of [['epic',54412],['momentum',75666]]){
    const data=readFileSync(resolveAsset('public/studio/'+id+'.skin'))
    assert.equal(data.length,count*2)
    assert.ok(data.some((v,i)=>i%2===1&&v<48))
    assert.ok(data.some((v,i)=>i%2===1&&v===255))
    assert.ok(data.some((v,i)=>i%2===0&&v>85))
  }
})
test('finish changes, diagnostic state and disposals stay local to their owner',()=>{
  const look=project('asian').look
  look.skinMelanin=40;look.skinRed=124
  applyFinish(look,'Oily')
  assert.equal(look.skinMelanin,40)
  assert.equal(look.skinRed,124)
  assert.equal(look.skinOil,72)
  const a=complexionUniforms(),b=skinMaterial(a)
  let disposed=0
  b.uniforms.skinDiffusion.value.addEventListener('dispose',()=>disposed++)
  b.uniforms.skinLight.value.z=4
  b.update(look)
  assert.equal(b.uniforms.skinLight.value.z,4)
  assert.equal(b.uniforms.skinOil.value.x,.72)
  b.dispose();a.dispose()
  assert.equal(disposed,1)
})
test('full project round trip preserves every skin setting and unrelated edits',async()=>{
  const s=project('asian')
  for(const c of skinControls)s.look[c.id]=c.max
  s.look.skin='#714335';s.look.eyeColor='#112233'
  const restored=await readProject(await bundle(s))
  assert.deepEqual(restored.look,s.look)
  assert.equal(restored.pose,s.pose)
})
test('micro-normal bake is centered, has variance and uses a complete 1024 square',()=>{
  const bytes=readFileSync(new URL('../public/studio/micro-normal.bin',import.meta.url))
  assert.equal(bytes.length,1024*1024*4)
  let x=0,y=0,variance=0,cavity=0
  for(let i=0;i<bytes.length;i+=4){
    x+=bytes[i]-128;y+=bytes[i+1]-128
    variance+=bytes[i+3]/1020;cavity+=bytes[i+2]/255
  }
  const n=1024*1024
  assert.ok(Math.abs(x/n)<.01&&Math.abs(y/n)<.01)
  assert.ok(Math.abs(variance/n-.00865)<.0001)
  assert.ok(Math.abs(cavity/n-.12783)<.0001)
})

test('Natural uses reproducible pore relief without any source textures',()=>{
  const look={skinTexture:0,skinNormal:0,skinPoreScale:45}
  applyFinish(look,'Natural')
  assert.deepEqual([look.skinTexture,look.skinPoreScale,look.skinNormal],[65,100,65])
  const cwd=mkdtempSync(join(tmpdir(),'skin-bake-'))
  try{
    mkdirSync(join(cwd,'public/studio'),{recursive:true})
    execFileSync(process.execPath,[fileURLToPath(new URL('../scripts/skin/micro.mjs',import.meta.url))],{cwd})
    const asset='public/studio/micro-normal.bin'
    assert.ok(readFileSync(join(cwd,asset)).equals(readFileSync(new URL('../'+asset,import.meta.url))))
  }finally{rmSync(cwd,{recursive:true,force:true})}
})
