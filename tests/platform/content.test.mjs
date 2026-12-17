import test from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {once} from 'node:events'
import {mkdtemp,rm,writeFile} from 'node:fs/promises'
import {createServer} from 'node:http'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {packageBase,supportsPackageRoute} from '../../services/package-catalog.mjs'
import {libraryStore} from '../../services/content-store.mjs'
import {packageHandler} from '../../services/package-service.mjs'
import {libraryProtocol,libraryItems,contentManifest,contentOrigin,manifestRecord,libraryObjects,objectName,
  libraryRoute,libraryStatusRoute} from '../../services/content-catalog.mjs'
import {hostedObjects} from '../../deploy/bucket.mjs'
import {webServer} from '../../deploy/web.mjs'
import {starter} from '../../src/content/starter.js'
import {names} from '../../src/app/studio-presets.js'
import {presets} from '../../src/head/catalog.js'

const pin=data=>({bytes:data.length,sha256:createHash('sha256').update(data).digest('hex')})
async function listen(t,server){
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  t.after(()=>server.close())
  return 'http://127.0.0.1:'+server.address().port
}

test('previous Companion keeps its existing routes without probing unsupported library endpoints',()=>{
  const previous={available:true,tools:true}
  const current={...previous,library:libraryProtocol}
  for(const path of [libraryRoute,libraryStatusRoute]){
    assert.equal(supportsPackageRoute(path,previous),false)
    assert.equal(supportsPackageRoute(path,current),true)
  }
  for(const service of [previous,current]){
    assert.equal(supportsPackageRoute(packageBase,service),true)
    assert.equal(supportsPackageRoute(libraryRoute+'/unknown',service),false)
  }
})

test('starter IDs and the independently versioned Humanoit library stay consistent',()=>{
  assert.equal(names.asian,'Petite')
  assert.equal(presets.neutral.label,'Neutral')
  assert.deepEqual(starter.feet.map(f=>f.id),['defined-instep','soft-porcelain','forefoot-contact'])
  assert.deepEqual(starter.hands.map(h=>h.id),['tapered-almond'])
  assert.ok(starter.hands.every(h=>h.name&&h.identity.version===1))
  assert.ok(starter.feet.every(f=>f.name&&f.identity.version===1))
  const ids=new Set(starter.garments.map(g=>g.id))
  assert.equal(ids.size,starter.garments.length)
  assert.deepEqual(starter.bodies[0].outfit,['sandShorts','sandTop'])
  for(const id of starter.bodies[0].outfit)assert.ok(ids.has(id))
  const reserved=new Set(['procedural'])
  for(const item of libraryItems){
    assert.ok(/^[a-z0-9-]{1,80}$/.test(item.id))
    if(item.kind==='skin')assert.equal(item.keys.length,3)
    for(const id of item.kind==='skin'?[item.id,item.id+'-gray']:[item.id]){
      assert.ok(!reserved.has(id),'Duplicate library ID '+id)
      reserved.add(id)
    }
    const bytes=Buffer.from(contentManifest(item))
    assert.deepEqual(manifestRecord(item.revision),pin(bytes))
    const {files}=JSON.parse(bytes)
    assert.equal(files.reduce((sum,f)=>sum+f.bytes,0),item.bytes)
    for(const record of [pin(bytes),...files])assert.ok(libraryObjects.has(objectName(record)))
  }
  assert.equal(libraryItems.find(item=>item.id==='porcelain').keys.length,3)
})

test('a later site release can install verified data, recover corruption and reuse the local cache',async t=>{
  const root=await mkdtemp(join(tmpdir(),'humanoit-library-'))
  t.after(()=>rm(root,{recursive:true,force:true}))
  const file=Buffer.from('synthetic map')
  const manifest=Buffer.from(JSON.stringify({format:'humanoit-content-1',id:'fixture',version:2,files:[pin(file)]}))
  const revision=manifest.length+'-'+pin(manifest).sha256
  const calls=[]
  let broken=true
  const download=async(path,record,progress)=>{
    calls.push(record.url)
    const bytes=record.sha256===pin(manifest).sha256?manifest:broken?Buffer.alloc(file.length):file
    await writeFile(path,bytes)
    progress(bytes.length)
  }
  const origin=await listen(t,createServer(packageHandler({root,pack:root,download})))
  const request=(route,key=revision,method='GET')=>fetch(origin+route,{method,headers:{origin,'X-Humanoit':key}})
  const check=async()=> (await request(libraryStatusRoute)).json()
  const install=async()=> (await (await request(libraryRoute,revision,'POST')).text()).trim().split('\n').map(JSON.parse).at(-1)
  assert.deepEqual(await check(),{installed:false})
  assert.equal((await request(libraryRoute,'../bad','POST')).status,400)
  assert.equal((await request(libraryRoute,revision+':-1')).status,400)
  assert.equal((await request(libraryRoute,revision+':0')).status,404)
  assert.deepEqual(calls,[])
  assert.ok((await install()).error)
  assert.deepEqual(await check(),{installed:false})
  broken=false
  assert.deepEqual(await install(),{verified:true,bytes:file.length})
  assert.deepEqual(await check(),{installed:true,bytes:file.length})
  assert.equal(await (await request(libraryRoute,revision+':0')).text(),file.toString())
  assert.equal((await request(libraryRoute,revision+':1')).status,404)
  assert.ok((await install()).verified)
  assert.deepEqual(calls,[manifest,file,file].map(data=>contentOrigin+pin(data).sha256))
})

test('the web host only streams allowed objects and rejects truncated upstream files',async t=>{
  const config={endpoint:'https://t3.storageapi.dev',bucketName:'fixture',region:'auto',
    urlStyle:'path',accessKeyId:'test',secretAccessKey:'test'}
  const hosted=hostedObjects(config,'humanoit-companion-cli-0123456789abcdef.zip')
  assert.equal(hosted.library('library/'+'0'.repeat(64),'GET'),undefined)
  assert.equal(hosted.library('library/../private','GET'),undefined)
  const file=Buffer.from('synthetic content')
  const key=objectName(pin(file))
  let length=file.length
  const origin=await listen(t,webServer({library(path,method){
    if(path===key)return {bytes:file.length,response:Promise.resolve(new Response(method==='HEAD'?null:file,
      {headers:{'Content-Length':String(length)}}))}
  }}))
  assert.equal((await fetch(origin+'/library/no')).status,404)
  assert.equal((await fetch(origin+'/'+key,{method:'HEAD'})).status,200)
  assert.equal(await (await fetch(origin+'/'+key)).text(),file.toString())
  length--
  assert.equal((await fetch(origin+'/'+key)).status,502)
})

test('cancelling a package preserves finished maps and a retry downloads just the rest',async t=>{
  const root=await mkdtemp(join(tmpdir(),'humanoit-cancel-'))
  t.after(()=>rm(root,{recursive:true,force:true}))
  const maps=[Buffer.from('synthetic color'),Buffer.from('synthetic roughness')]
  const manifest=Buffer.from(JSON.stringify({format:'humanoit-content-1',id:'cancel',version:1,files:maps.map(pin)}))
  const revision=manifest.length+'-'+pin(manifest).sha256
  const inputs=[manifest,...maps]
  const calls=[]
  const store=libraryStore({root,pack:root,download:async(path,record)=>{
    const input=inputs.find(bytes=>pin(bytes).sha256===record.sha256)
    calls.push(record.sha256)
    await writeFile(path,input)
  }})
  const stop=new AbortController()
  await assert.rejects(store.install(revision,()=>stop.abort(),stop.signal),{name:'AbortError'})
  await assert.rejects(store.check(revision))
  assert.deepEqual(await store.get(revision,0),maps[0])
  const total=await store.install(revision,()=>{},new AbortController().signal)
  assert.equal(total,maps[0].length+maps[1].length)
  assert.deepEqual(calls,inputs.map(bytes=>pin(bytes).sha256))
})

test('invalid library manifests never trigger file requests',async t=>{
  const root=await mkdtemp(join(tmpdir(),'humanoit-bad-manifest-'))
  t.after(()=>rm(root,{recursive:true,force:true}))
  const file=pin(Buffer.from('synthetic map'))
  for(const bad of [{id:'../invalid'},{version:0},{files:[]},{files:[null]},{files:[{...file,sha256:'bad'}]},
    {files:[{...file,bytes:0}]},{files:Array(65).fill(file)},{files:Array(5).fill({...file,bytes:64*1024*1024})}]){
    const doc=Buffer.from(JSON.stringify({format:'humanoit-content-1',id:'fixture',version:1,files:[file],...bad}))
    const revision=doc.length+'-'+pin(doc).sha256
    const calls=[]
    const store=libraryStore({root,pack:root,download:async(path,record)=>{
      calls.push(record.url)
      await writeFile(path,doc)
    }})
    await assert.rejects(store.install(revision,()=>{},new AbortController().signal),/library|too large/)
    assert.deepEqual(calls,[contentOrigin+pin(doc).sha256])
  }
})

test('first setup offers the official face and hairstyle as separate verified packages',async()=>{
  const {facePackages,hairPackages,faceRecipe,verifiedFile}=await import('../../src/content/character-library.js')
  const face=facePackages.find(item=>item.id==='sora-05')
  const hair=hairPackages.find(item=>item.id==='shadow-blonde')
  assert.ok(face.starter&&hair.starter)
  assert.equal(face.title,'Sora 05')
  assert.equal(hair.title,'Shadow Blonde · Layered Waves')
  assert.match(hair.strandSha256,/^[0-9a-f]{64}$/)
  assert.deepEqual(hair.keys.map(key=>key.split('.').pop()),['jpg','hair'])
  for(const key of [...face.keys,...hair.keys])await assert.rejects(verifiedFile(key,new Uint8Array(1)),/verification/)
  const data={format:'humanoit-face-1',id:face.id,version:face.version,head:{preset:'neutral'},look:{},lighting:{}}
  const bytes=Buffer.from(JSON.stringify(data))
  assert.deepEqual(faceRecipe(face,bytes).head,data.head)
  assert.throws(()=>faceRecipe(hair,bytes),/does not match/)
  assert.throws(()=>faceRecipe({...face,version:99},bytes),/does not match/)
})
