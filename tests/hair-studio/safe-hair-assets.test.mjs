import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdir,mkdtemp,readFile,readdir,rm,writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {dirname,join} from 'node:path'
import {deflateRawSync} from 'node:zlib'
import {hairAssets,hairAssetBytes,hairAssetTerms,hasHairAssets,installHairAssets,verifyHairAssets} from '../../services/safe-hair-assets.mjs'

async function fixture(t){
  const dir=await mkdtemp(join(tmpdir(),'hair assets '))
  t.after(()=>rm(dir,{recursive:true,force:true}))
  return dir
}

test('the on-demand manifest pins local paths, revisions, archive spans and hashes',()=>{
  const paths=hairAssets.map(a=>a.path)
  assert.equal(new Set(paths).size,paths.length)
  assert.ok(Object.isFrozen(hairAssets))
  for(const asset of hairAssets){
    assert.ok(Object.isFrozen(asset))
    assert.match(asset.path,/^(assets|features|model|template)\/[\w./-]+$/)
    assert.ok(!asset.path.includes('..'))
    assert.match(asset.sha256,/^[0-9a-f]{64}$/)
    assert.ok(Number.isSafeInteger(asset.bytes)&&asset.bytes>0)
    if(asset.compressed){
      assert.match(asset.url,/^https:\/\/www\.dropbox\.com\//)
      assert.ok(asset.start>0&&asset.compressed>0&&asset.start+asset.compressed<22e6)
    }else if(asset.path.endsWith('.task')){
      assert.match(asset.url,/^https:\/\/storage\.googleapis\.com\/mediapipe-models\/.+\/1\/face_landmarker.task$/)
    }else assert.match(asset.url,/^https:\/\/(raw\.githubusercontent\.com|huggingface\.co)\/.+\/[a-f0-9]{40}\//)
  }
  assert.equal(hairAssetBytes,hairAssets.reduce((n,f)=>n+(f.compressed??f.bytes),0))
  assert.ok(hairAssetBytes<1.2e9)
  for(const file of ['assets/safehair_hair20k.pt','assets/curl_bank.npz','assets/face-parsing/model.safetensors',
    'assets/face_landmarker.task','features/dinov2/LICENSE','features/dinov2/models/vision_transformer.py',
    'model/source/SAFE-Hair/scripts/build_template.py','model/source/SAFE-Hair/safe_hair/wild.py',
    'template/raw/head_model.obj','template/raw/strands00001.data','template/raw/strands00002.data'])assert.ok(paths.includes(file))
  assert.ok(!paths.includes('assets/usc_template.npz'))
  assert.ok(hairAssetTerms.every(term=>term.url.startsWith('https://')))
  assert.match(hairAssetTerms.find(term=>term.name==='USC-HairSalon').note,/internal noncommercial/i)
})

test('only HTTPS publisher redirects can receive the request',async t=>{
  const home=await fixture(t)
  let target
  const request=t.mock.method(globalThis,'fetch',async(url,init)=>{
    assert.equal(url.href,hairAssets[0].url)
    assert.equal(init.redirect,'manual')
    return Response.redirect(target)
  })
  for(target of ['http://www.dropbox.com/plain','https://www.dropbox.com.example.com/','https://127.0.0.1/','https://www.dropbox.com:9090/']){
    await assert.rejects(installHairAssets(home),/Unexpected publisher redirect/)
  }
  assert.equal(request.mock.callCount(),4)
})

const first=hairAssets[0]
const range=first.start+'-'+(first.start+first.compressed-1)
const partial=body=>new Response(body,{status:206,headers:{'content-range':'bytes '+range+'/3451499650'}})
test('the geometry download requires exact byte ranges across the publisher CDN redirect',async t=>{
  const home=await fixture(t)
  let response
  const request=t.mock.method(globalThis,'fetch',async(url,init)=>{
    assert.equal(init.headers.range,'bytes='+range)
    return url.hostname==='www.dropbox.com'?Response.redirect('https://cdn.dl.dropboxusercontent.com/test'):response
  })
  for(response of [
    new Response('no range support'),
    new Response('other file',{status:206,headers:{'content-range':'bytes 0-1/2'}}),
    partial(new Uint8Array(first.compressed+1))
  ])await assert.rejects(installHairAssets(home),/Unexpected download response|exceeded expected size/)
  assert.equal(request.mock.callCount(),6)
  assert.equal(await verifyHairAssets(home),false)
  assert.deepEqual(await readdir(dirname(join(home,first.path))),[])
})

test('a wrong digest or oversized decompressed output cannot replace a cached file or leave a partial file',async t=>{
  const home=await fixture(t),file=join(home,first.path)
  await mkdir(dirname(file),{recursive:true})
  // Even an existing file of exactly the expected size must be rehashed.
  const previous=Buffer.alloc(first.bytes,1)
  await writeFile(file,previous)
  const progress=[]
  let size=first.bytes
  t.mock.method(globalThis,'fetch',async()=>{
    const blob=Buffer.alloc(first.compressed)
    deflateRawSync(Buffer.alloc(size)).copy(blob)
    return partial(blob)
  })
  await assert.rejects(installHairAssets(home,{progress:event=>progress.push(event)}),/SHA-256 verification failed/)
  assert.equal(progress.at(-1).bytes,first.compressed)
  assert.equal(progress.at(-1).totalBytes,hairAssetBytes)
  ++size
  await assert.rejects(installHairAssets(home),/File exceeded expected size/)
  assert.deepEqual(await readFile(file),previous)
  assert.deepEqual(await readdir(dirname(file)),['head_model.obj'])
  assert.equal(hasHairAssets(home),false)
})

test('aborting setup before or during a download prevents publishing the file',async t=>{
  const home=await fixture(t),controller=new AbortController()
  const request=t.mock.method(globalThis,'fetch',async()=>{
    controller.abort()
    return partial(Buffer.alloc(4))
  })
  const run=()=>installHairAssets(home,{signal:controller.signal})
  await assert.rejects(run(),{name:'AbortError'})
  await assert.rejects(run(),{name:'AbortError'})
  assert.equal(request.mock.callCount(),1)
  assert.deepEqual(await readdir(dirname(join(home,first.path))),[])
})

test('every publisher appears in the review with its actual compressed transfer size',async()=>{
  const {hairPackage}=await import('../../services/safe-hair-package.mjs')
  assert.equal(hairPackage.downloadBytes,hairAssetBytes)
  assert.equal(hairPackage.terms.reduce((n,t)=>n+(t.bytes??0),0),hairAssetBytes)
  assert.equal(hairPackage.terms.reduce((n,t)=>n+(t.files??0),0),hairAssets.length)
  assert.match(hairPackage.revision,/^[a-f0-9]{64}$/)
  for(const asset of hairAssets){
    const term=hairPackage.terms.find(t=>t.name===asset.publisher)
    assert.equal(term.host,new URL(asset.url).hostname)
    assert.ok(term.note)
  }
})

test('a linked input directory cannot redirect package writes',async t=>{
  const {symlink}=await import('node:fs/promises')
  const home=await fixture(t),other=await fixture(t)
  await symlink(other,join(home,'template'),'junction')
  const network=t.mock.method(globalThis,'fetch',()=>{throw Error('Unexpected transfer')})
  await assert.rejects(installHairAssets(home),/package link/)
  assert.equal(network.mock.callCount(),0)
  assert.deepEqual(await readdir(other),[])
})
