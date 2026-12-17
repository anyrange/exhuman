import test from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {copyFile,mkdir,mkdtemp,readFile,readdir,rm,truncate,writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join,resolve} from 'node:path'
import {gunzipSync} from 'node:zlib'
import {convertBody} from '../../services/character-body/index.mjs'
import {bodyInput} from '../../services/character-body/dna.mjs'
import {surface,masks} from '../../services/character-body/geometry.mjs'
import {rig} from '../../services/character-body/rig.mjs'
import {characterPackages,managedFolder} from '../../services/character-catalog.mjs'

const key='Runtime/epic/form-v1.bin'
const fixture=process.env.HUMANOIT_TEST_BODY_DNA
async function temp(t){
  const root=await mkdtemp(join(tmpdir(),'humanoit-body-'))
  t.after(()=>rm(root,{recursive:true,force:true}))
  return root
}

test('the body reader and publisher catalog pin one identical DNA input',()=>{
  const {sources,outputs}=characterPackages.body
  assert.deepEqual(outputs,[key])
  assert.equal(sources.length,1)
  const [{name,sha256,bytes}]=sources
  assert.equal(name,'body_model.dna')
  assert.deepEqual({sha256,bytes},bodyInput)
})

test('the converter rejects wrong files, including same-size inputs, and does not touch existing output',async t=>{
  const root=await temp(t),source=join(root,'source'),output=join(root,'target')
  await writeFile(source,'other revision')
  await writeFile(output,'original')
  await assert.rejects(convertBody({source:'relative',output}),/absolute paths/)
  await assert.rejects(convertBody({source,output}),/Unexpected body model/)
  await truncate(source,bodyInput.bytes)
  await assert.rejects(convertBody({source,output}),/verified UE/)
  assert.equal(await readFile(output,'utf8'),'original')
})

test('an interrupted conversion stops before reading files or creating output folders',async t=>{
  const root=await temp(t),source=join(root,'missing'),output=join(root,'new','body')
  const controller=new AbortController()
  await assert.rejects(convertBody({source,output,signal:controller.signal,
    progress:()=>controller.abort()}),{name:'AbortError'})
  assert.deepEqual(await readdir(root),[])
})

test('UV seams, mirrored masks, and quad winding survive the surface conversion',()=>{
  const model={
    base:[0,0,0,1,0,0,1,1,0,0,1,0],
    positions:[0,1,2,3,0],texcoords:[0,1,2,3,4],
    faces:[0,1,2,3,4,1,2,3],u:[0,1,1,0,.5],v:[0,0,1,1,0],vertexCount:4,
    meta:{part_weights:{arm_l:[[0,1],[3,.2]],arm_r:[[1,1],[3,.2]],neck:[[2,.5]]}}
  }
  const {baseIndex,quads,diagonal}=surface(model)
  assert.deepEqual([...baseIndex],[0,0,1,2,3])
  assert.deepEqual([...quads],[0,2,3,4,1,2,3,4])
  assert.deepEqual([...diagonal],[0,0])
  const fields=masks(model)
  assert.deepEqual(fields.regionNames,['arm','neck'])
  assert.deepEqual([...fields.masks],[255,255,0,102,0,0,128,0])
})

test('the packed basis inserts morph channels before inherited skin translations',()=>{
  const result=rig({
    globalBasis:[],vertexCount:1,rawNames:['shape','move'],parents:[-1,0],
    translation:[0,0,0,2,1,0],rotation:[0,0,0,0,0,0],
    targetIds:new Map([[1,0]]),shapes:[{channel:1,vertices:[0],delta:[1,2,3]}],
    groups:[{cols:[1],rows:[0,10],values:[1,4]}],
    skin:{offsets:[0,2],jointIds:[0,1],weights:[.75,.25]}
  })
  assert.deepEqual([...result.basisIds],[0,1])
  assert.deepEqual([...result.basis],[1,2,3,1,1,0])
  assert.deepEqual([...result.basisOffsets],[0,2])
  assert.deepEqual([...result.jointBase],[0,0,0,2,1,0])
})

// Use a developer-supplied licensed fixture only. This test never downloads
// external content and never reads or modifies a user's prepared installation.
test('an isolated body install produces the original FRMA payload and reuses it offline',
  {skip:!fixture&&'Set HUMANOIT_TEST_BODY_DNA to a licensed body_model.dna'},async t=>{
    const {installCharacter}=await import('../../services/character-install.mjs')
    const {readMountedFile}=await import('../../services/package-store.mjs')
    const {readEpic}=await import('../../src/epic/archive.js')
    const {packResponse}=await import('../../src/platform/web/pack.js')
    const root=await temp(t),pack=join(root,'absent'),source=resolve(fixture)
    const cache=join(root,managedFolder,'sources')
    await mkdir(cache,{recursive:true})
    await copyFile(source,join(cache,bodyInput.sha256))
    const events=[]
    const options={pack,root,progress:e=>events.push(e),signal:new AbortController().signal,
      receivePack:()=>assert.fail('unexpected network request')}
    const controller=new AbortController()
    await assert.rejects(installCharacter('body',{...options,signal:controller.signal,progress:event=>{
      if(event.message?.includes('deformation weights'))controller.abort()
    }}),{name:'AbortError'})
    assert.deepEqual(await readdir(join(root,managedFolder)),['sources'])
    await installCharacter('body',options)
    const bytes=await readMountedFile(key,pack,root)
    const raw=gunzipSync(bytes)
    assert.equal(raw.length,23428560)
    assert.equal(createHash('sha256').update(raw).digest('hex'),'9d026cf90e634d18f8049bb7becc7dd3bd1922589b3d2ce102c87bc150a79198')
    const mounted={read:async k=>new Blob([await readMountedFile(k,pack,root)])}
    const response=await packResponse(mounted,'epic/form-v1.bin')
    assert.equal(response.status,200)
    const data=await readEpic({bytes:new Uint8Array(await response.arrayBuffer())})
    assert.equal(data.vertexCount,54412)
    assert.equal(data.basis.length,3968298)
    assert.ok(events.some(e=>e.message?.includes('deformation weights')))
    await rm(cache,{recursive:true})
    events.length=0
    await installCharacter('body',options)
    assert.equal(events.length,1)
    await assert.rejects(convertBody({source,output:join(root,managedFolder,'body',key)}),{code:'EEXIST'})
    assert.ok((await readMountedFile(key,pack,root)).equals(bytes))
  })
