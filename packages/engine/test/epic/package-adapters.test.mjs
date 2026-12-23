import test from 'node:test'
import assert from 'node:assert/strict'
import files from '../../../setup/pack-files.json' with {type:'json'}
import {readMountedFile} from '../../../setup/package-store.mjs'
import {expectedHash} from '../../../setup/package-catalog.mjs'
import {readRuntime,runtimeURL,presetPreview,readBodyTile} from '../../src/epic/package-reader.ts'
import {writeDNA,writeCharacterFile,isCharacterFile} from '../../src/epic/package-writer.ts'
import {readIdentity,dnaKind,fingerprint} from '../../src/epic/identity-files.ts'

const modelAsset='epic/form-v1.bin'
const isInstalled=key=>readMountedFile(key).then(()=>true,()=>false)
const installed=await isInstalled('Runtime/'+modelAsset)

test('user filenames and URLs cannot become runtime inputs',async()=>{
  for(const key of [null,{},'constructor','epic/../head/model-v1.bin','evil.wasm','../'+modelAsset,
    '/'+modelAsset,'https://example.com/'+modelAsset,modelAsset+'?v=1','Tables/portrait/head-textures.json']){
    assert.throws(()=>runtimeURL(key),/Unknown character/)
    await assert.rejects(readRuntime(key),/Unknown character/)
  }
  assert.throws(()=>runtimeURL(modelAsset,'https://example.com/'),/editor origin/)
  for(const tile of [-1,.5,'1',9])await assert.rejects(readBodyTile(tile),/Invalid body texture/)
  await assert.rejects(readRuntime(modelAsset,{signal:AbortSignal.abort()}),{name:'AbortError'})
  assert.equal(presetPreview('user'),null)
  assert.equal(presetPreview('../unknown'),null)
  assert.equal(presetPreview('epic-asian'),'./thumbs/epic-asian.jpg')
})

test('a same-origin stream reports progress, propagates cancellation and rejects size mismatches',async t=>{
  const name='thumbs/head-neutral.jpg',length=files['Runtime/'+name].bytes
  const {signal}=new AbortController(),progress=[]
  globalThis.window={}
  t.after(()=>{delete globalThis.window})
  let received=length
  const request=t.mock.method(globalThis,'fetch',async(url,options)=>{
    assert.equal(url,'./'+name)
    assert.equal(options.mode,'same-origin')
    assert.equal(options.redirect,'error')
    assert.equal(options.signal,signal)
    return new Response(new ReadableStream({
      start(stream){
        stream.enqueue(Uint8Array.of(7))
        stream.enqueue(new Uint8Array(received-1))
        stream.close()
      }
    }))
  })
  const open=()=>readRuntime(name,{signal,onProgress:value=>progress.push(value)})
  const bytes=await open()
  assert.equal(bytes.length,length)
  assert.equal(bytes[0],7)
  assert.deepEqual(progress,[1/length,1])
  received=length-1
  await assert.rejects(open(),/Incomplete/)
  await assert.rejects(readRuntime(name,{signal}),/Incompatible/)
  received=length+1
  await assert.rejects(open(),/Oversized/)
  assert.equal(request.mock.callCount(),4)
})

test('standalone character downloads exclude rig files and reject unknown layouts',async()=>{
  for(const kind of ['combined','body','face','posed']){
    assert.equal(isCharacterFile(kind),false)
    await assert.rejects(writeCharacterFile({},kind),/Unsupported/)
  }
  for(const kind of ['bodyState','faceState','templates'])assert.equal(isCharacterFile(kind),true)
  assert.equal(isCharacterFile('csv'),false)
  await assert.rejects(writeCharacterFile({},'../file'),/Unsupported/)
  await assert.rejects(writeDNA(null,'garment',null,{}),/Unknown/)
  await assert.rejects(readIdentity(null,'garment',new Uint8Array()),/Unknown/)
})

test('Node loads a standalone transferable runtime from verified local roots',{
  skip:!installed&&'Requires the installed body model.'
},async()=>{
  const bytes=await readRuntime(modelAsset)
  const digest=await fingerprint(bytes)
  assert.equal(bytes.buffer.byteLength,bytes.length)
  assert.equal(digest,expectedHash(files['Runtime/'+modelAsset],bytes.length))
  const transferred=structuredClone(bytes,{transfer:[bytes.buffer]})
  assert.equal(bytes.length,0)
  assert.equal(await fingerprint(transferred),digest)
})

const required=Object.entries(files).filter(([key,file])=>file.group==='character'&&!key.startsWith('Runtime/thumbs/'))
test('the installed reader and writer round trip the editable body, combined mesh and neutral face',{
  skip:!(await Promise.all(required.map(([key])=>isInstalled(key)))).every(Boolean)&&'Requires the locally installed character package.'
},async()=>{
  const {getEngine,project,calculate}=await import('../../src/app/models.ts')
  const root=await getEngine('epic')
  await Promise.all([root.enableHead(),root.enableReference()])
  const s=project('asian')
  const model=calculate(root,s)
  for(const layout of ['body','combined','face']){
    const bytes=await writeDNA(root,layout,model,s)
    const kind=await dnaKind(bytes)
    assert.equal(kind,layout==='face'?'face':'body')
    const result=await readIdentity(root,kind,bytes)
    if(kind==='face')assert.deepEqual(result.head,s.head)
    else{
      assert.equal(result.info.variant,layout)
      assert.deepEqual(result.state,s)
    }
  }
})
