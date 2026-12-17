import test from 'node:test'
import assert from 'node:assert/strict'
import {packSample,librarySlot} from '../src/skin/library.js'
import {applyFinish,skinDefaults,skinLibrary,skinSamples} from '../src/skin/parameters.js'
import {skinValues,readSkinFile} from '../src/skin/file.js'
import {inventory,addonPaths} from '../services/package-catalog.mjs'
import {project} from '../src/app/models.js'
import {bundle,readProject} from '../src/app/storage.js'

test('the three local maps are optional and are not character dependencies',()=>{
  const paths=['color','gray','normal'].map(name=>addonPaths.get('skin/porcelain/'+name+'.png'))
  assert.equal(new Set(paths).size,3)
  assert.deepEqual(inventory([]).porcelain.missing,paths)
  assert.deepEqual(inventory(paths).porcelain.missing,[])
  assert.deepEqual(inventory(paths).character,inventory([]).character)
})

test('tiling constant inputs preserves color, mask and neutral slopes across edges',()=>{
  const solid=rgba=>Uint8Array.from({length:8*8*4},(_,i)=>rgba[i%4])
  const color=solid([200,145,110,255]),gray=solid([86,86,86,255]),normal=solid([128,128,255,255])
  const {data,width,mean}=packSample(color,gray,normal,8,2)
  assert.equal(width,6)
  assert.deepEqual(mean,[200,145,110,86,128,128].map(x=>x/255))
  for(let i=0;i<width*width*4;i+=4){
    assert.deepEqual([...data.subarray(i,i+4)],[200,145,110,86])
    assert.deepEqual([...data.subarray(i+144,i+148)],[128,128,128,128])
  }
  assert.throws(()=>packSample(color,gray,normal.subarray(4),8,2),/dimensions/)
})

test('missing and invalid maps leave procedural skin usable and allow retry',async()=>{
  const messages=[]
  let calls=0
  const slot=librarySlot(text=>messages.push(text),async()=>{
    calls++
    throw Error('Missing or invalid')
  })
  slot.update(undefined,skinDefaults)
  assert.equal(calls,0)
  for(const id of ['porcelain','porcelain-gray']){
    slot.update(id,skinDefaults)
    await assert.rejects(slot.ready(),/unavailable/)
    assert.match(messages.at(-1),/Packages/)
    assert.equal(slot.uniforms.skinSample.value.x,0)
    slot.update('procedural',skinDefaults)
    await slot.ready()
    assert.equal(messages.at(-1),'')
  }
  assert.equal(calls,2)
  slot.dispose()
})

test('a delayed sample respects the latest selection and releases on disposal',async()=>{
  let freed=0
  const sample={texture:{},mean:Array(6).fill(.5),release:()=>freed++}
  const slot=librarySlot(()=>{},async()=>sample)
  slot.update('porcelain',skinDefaults)
  slot.update('procedural',skinDefaults)
  await slot.ready()
  assert.equal(slot.uniforms.skinSample.value.x,0)
  slot.update('porcelain-gray',{...skinDefaults,skinTileWidth:150})
  assert.equal(slot.uniforms.skinSample.value.x,.15)
  assert.equal(slot.uniforms.skinSampleMode.value.z,1)
  slot.dispose()
  const closed=librarySlot(()=>{},async()=>sample)
  closed.update('porcelain',skinDefaults)
  closed.dispose()
  await closed.ready()
  assert.equal(freed,2)
  assert.equal(closed.uniforms.skinSampleMap.value,null)
})

test('library choice and detail survive finishes, skin files and projects without attachments',async()=>{
  const state=project('asian')
  Object.assign(state.look,{skinLibrary:'porcelain',skinTileTint:42})
  applyFinish(state.look,'Dewy')
  const reopened=await readProject(await bundle(state))
  assert.equal(reopened.look.skinLibrary,'porcelain')
  assert.equal(reopened.look.skinTileTint,42)
  assert.deepEqual(reopened.attachments,{})
  const file={format:'humanoit-skin-1',skin:skinValues(reopened.look)}
  assert.deepEqual(readSkinFile(file),file.skin)
  file.skin.skinLibrary='../unknown'
  assert.throws(()=>readSkinFile(file),/library/)
  for(const k of Object.keys(file.skin))if(/^skin(Tile|Library)/.test(k))delete file.skin[k]
  assert.equal(readSkinFile(file).skinLibrary,'procedural')
})

test('a late texture load cannot replace a newer library selection',async t=>{
  const item={id:'fixture',title:'Synthetic skin'}
  skinSamples.set(item.id,{item,gray:false,label:item.title})
  skinLibrary[item.id]=item.title
  t.after(()=>{skinSamples.delete(item.id);delete skinLibrary[item.id]})
  const releases=[]
  const sample=id=>({texture:{id},mean:Array(6).fill(.5),release:()=>releases.push(id)})
  let resolve
  const first=new Promise(done=>{resolve=done})
  const slot=librarySlot(()=>{},async entry=>entry===item?sample(entry.id):first)
  slot.update('porcelain',skinDefaults)
  slot.update(item.id,skinDefaults)
  await slot.ready()
  resolve(sample('porcelain'))
  await new Promise(done=>setImmediate(done))
  assert.equal(slot.uniforms.skinSampleMap.value.id,item.id)
  assert.deepEqual(releases,['porcelain'])
  slot.dispose()
  assert.deepEqual(releases,['porcelain',item.id])
})
