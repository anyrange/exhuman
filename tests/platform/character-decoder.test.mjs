import test from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {mkdir,mkdtemp,readFile,readdir,rm,stat,symlink,writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {gzipSync} from 'node:zlib'
import {checkDecoder,installDecoder,stageDecoder} from '../../services/character-grooms/decoder.mjs'
import pins from '../../services/character-grooms/decoder-pins.json' with {type:'json'}
import catalog from '../../services/character-pins.json' with {type:'json'}
import {sourceHost} from '../../services/character-catalog.mjs'

const skip=!pins.inputs[process.platform]||!(process.arch==='x64'||process.platform==='darwin'&&process.arch==='arm64')
const digest=(data,algo='sha256')=>createHash(algo).update(data).digest('hex')
const data=Buffer.from('synthetic converter dependency')
const raw=Buffer.concat([Buffer.from('other'),data]),archive=gzipSync(raw)

test('decoder archives are pinned to the same release as the character inputs',()=>{
  assert.equal(pins.manifestSha256,catalog.manifestSha256)
  for(const [os,target] of Object.entries({darwin:'osx-arm64',win32:'win-x64',linux:'linux-x64'})){
    const item=pins.inputs[os]
    assert.ok(item.path.includes('/'+pins.version+'/runtimes/'+target+'/native/'))
    assert.match(item.pack,/^[0-9a-f]{40}$/)
    assert.match(item.blob,/^[0-9a-f]{40}$/)
    assert.match(item.sha256,/^[0-9a-f]{64}$/)
    assert.ok(item.compressed>0&&item.offset+item.bytes<=item.expanded)
  }
})

// Exercise installation with a synthetic member. No real decoder is read,
// executed, fetched or added to the fixtures.
async function fixture(t){
  const root=await mkdtemp(join(tmpdir(),'humanoit-decoder-'))
  t.after(()=>rm(root,{recursive:true,force:true}))
  for(const [key,value] of Object.entries({HUMANOIT_PACKAGES_ROOT:root,HUMANOIT_GROOM_OODLE:''})){
    const old=process.env[key]
    t.after(()=>{if(old===undefined)delete process.env[key];else process.env[key]=old})
    process.env[key]=value
  }
  const item=pins.inputs[process.platform],original={...item}
  t.after(()=>Object.assign(item,original))
  Object.assign(item,{pack:digest(raw,'sha1'),expanded:raw.length,compressed:archive.length,
    sha256:digest(data),blob:digest(data,'sha1'),bytes:data.length,offset:5})
  const dir=join(root,'decoder-'+pins.version)
  const mock=t.mock.method(globalThis,'fetch',async(url,options)=>{
    assert.equal(url,sourceHost+'/'+item.remote+'/'+item.pack)
    assert.equal(options.redirect,'error')
    return new Response(archive)
  })
  return {root,dir,file:join(dir,item.sha256),mock}
}

test('only explicit setup downloads a decoder and it rechecks cached bytes before each use',{skip},async t=>{
  const {root,dir,file,mock}=await fixture(t)
  const status=await checkDecoder()
  assert.equal(status.available,false)
  assert.match(status.reason,/Choose Download/)
  await assert.rejects(stageDecoder(root),/HUMANOIT_GROOM_OODLE/)
  assert.equal(mock.mock.callCount(),0)
  const messages=[]
  assert.deepEqual(await installDecoder({progress:event=>messages.push(event.message)}),{available:true})
  assert.ok(messages.every(Boolean)&&messages.at(-1).startsWith('Verified'))
  assert.deepEqual(await readdir(dir),[digest(data)])
  assert.deepEqual(await readFile(file),data)
  if(process.platform!=='win32')assert.equal((await stat(file)).mode&0o077,0)
  assert.deepEqual(await checkDecoder(),{available:true})
  await installDecoder()
  assert.equal(mock.mock.callCount(),1)
  await writeFile(file,Buffer.alloc(data.length))
  await assert.rejects(stageDecoder(root),/HUMANOIT_GROOM_OODLE/)
  await installDecoder()
  assert.equal(mock.mock.callCount(),2)
  await stageDecoder(root)
  assert.deepEqual(await readFile(join(root,process.platform==='win32'?'decoder.dll':'decoder')),data)
})

test('a bad override, cancellation, linked folder or wrong archive cannot install a decoder',{skip},async t=>{
  const {root,dir,mock}=await fixture(t)
  process.env.HUMANOIT_GROOM_OODLE='relative'
  await assert.rejects(installDecoder(),/HUMANOIT_GROOM_OODLE/)
  delete process.env.HUMANOIT_GROOM_OODLE
  await assert.rejects(installDecoder({signal:AbortSignal.abort()}),{name:'AbortError'})
  const outside=join(root,'outside')
  await mkdir(outside)
  await symlink(outside,dir,'junction')
  await assert.rejects(installDecoder(),/link|verify/)
  assert.deepEqual(await readdir(outside),[])
  assert.equal(mock.mock.callCount(),0)
  await rm(dir)
  mock.mock.mockImplementation(async()=>new Response('different archive'))
  await assert.rejects(installDecoder(),/Incomplete source/)
  assert.deepEqual(await readdir(dir),[])
})
