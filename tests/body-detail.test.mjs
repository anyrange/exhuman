import test from 'node:test'
import assert from 'node:assert/strict'
import {packBodyDetail} from '../services/body-detail.mjs'
import {acquireBodyDetail} from '../src/skin/body-detail.js'
import {applyFinish} from '../src/skin/parameters.js'
import {readSkinFile,skinValues} from '../src/skin/file.js'
import {captureFace,useFace} from '../src/app/face-recipe.js'
import {project} from '../src/app/models.js'
import {stateFor} from '../src/app/runtime.js'
import {normalizeProject} from '../src/app/storage.js'

test('only new Petite projects start with subtle body texture',()=>{
  const s=stateFor('asian','epic')
  assert.equal(s.look.skinBodyDefinition,10)
  assert.equal(stateFor(undefined,'epic').look.skinBodyDefinition,10)
  assert.equal(stateFor('neutral','epic').look.skinBodyDefinition,100)
  for(const value of [0,10,100,148]){
    s.look.skinBodyDefinition=value
    assert.equal(normalizeProject(s).look.skinBodyDefinition,value)
  }
})

test('body normals and cavities decode independently with row wrap and one green flip',()=>{
  const packed=Buffer.alloc(48,255)
  packed.set([128,127,255, 130,120,251, 254,3,0, 1,255,2])
  packed.set([100,0,0, 0,255,0, 0,0,100, 0,1,100],12)
  assert.deepEqual([...packBodyDetail(packed,2)],[
    128,128,255,42, 130,135,251,0,
    126,125,255,57, 131,136,253,15
  ])
  assert.throws(()=>packBodyDetail(packed.subarray(1),2),/dimensions/)
})

test('comparison shares the body tile until the last material releases it',async t=>{
  const fetch=t.mock.method(globalThis,'fetch',async()=>new Response(new Uint8Array(2048*2048*4)))
  const [a,b]=await Promise.all([acquireBodyDetail(),acquireBodyDetail()])
  assert.equal(fetch.mock.callCount(),1)
  assert.equal(a.texture,b.texture)
  assert.equal(a.texture.generateMipmaps,true)
  let disposed=0
  a.texture.addEventListener('dispose',()=>disposed++)
  a.release();a.release()
  assert.equal(disposed,0)
  b.release()
  assert.equal(disposed,1)
})

test('body definition survives face and finish changes, including an explicit zero',()=>{
  const s=project('asian')
  s.look.skinBodyDefinition=0
  applyFinish(s.look,'Dewy')
  useFace(s,captureFace(project('neutral')))
  assert.equal(s.look.skinBodyDefinition,0)
  const file={format:'humanoit-skin-1',skin:skinValues(s.look)}
  assert.equal(readSkinFile(file).skinBodyDefinition,0)
  delete file.skin.skinBodyDefinition
  assert.equal(readSkinFile(file).skinBodyDefinition,100)
})

test('only the latest texture choice publishes, even after a late response or disposal',async t=>{
  const {bodyTextureSlot}=await import('../src/skin/body-detail.js')
  const finish=new Map()
  t.mock.method(globalThis,'fetch',async url=>new Promise(resolve=>{
    finish.set(Number(url.split('/').pop()),()=>resolve({ok:true,arrayBuffer:()=>new ArrayBuffer(2048*2048*4)}))
  }))
  const pending=acquireBodyDetail()
  finish.get(2)()
  const first=await pending,uniform={value:first.texture}
  const slot=bodyTextureSlot(first,uniform,()=>{})
  const old=slot.select(0),newer=slot.select(5)
  finish.get(5)()
  await newer
  const live=uniform.value
  assert.notEqual(live,first.texture)
  finish.get(0)()
  await old
  assert.equal(uniform.value,live)
  const last=slot.select(7)
  slot.dispose()
  finish.get(7)()
  await last
  assert.equal(uniform.value,live)
})

test('body textures are independent of faces and older skin files use the original set',()=>{
  const s=project('asian')
  s.look.skinBodyTexture=6
  useFace(s,captureFace(project('neutral')))
  applyFinish(s.look,'Natural')
  assert.equal(s.look.skinBodyTexture,6)
  const file={format:'humanoit-skin-1',skin:skinValues(s.look)}
  assert.equal(readSkinFile(file).skinBodyTexture,6)
  delete file.skin.skinBodyTexture
  assert.equal(readSkinFile(file).skinBodyTexture,2)
})
