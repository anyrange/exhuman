import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {mkdtemp,realpath,rm,symlink,writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {zipSync} from 'fflate'
import {companionDownloads} from '../../services/web-downloads.mjs'

test('the static build works alone and emits only verified companion packages',async t=>{
  const root=await realpath(await mkdtemp(join(tmpdir(),'humanoit-downloads-')))
  t.after(()=>rm(root,{recursive:true,force:true}))
  const emitted=new Map()
  const build=()=>companionDownloads(({fileName,source})=>emitted.set(fileName,source),root)
  const manifest=()=>JSON.parse(emitted.get('companion/manifest.json'))
  await writeFile(join(root,'private.txt'),'ignored')
  await build()
  assert.deepEqual(manifest(),{protocol:1,downloads:[]})
  const sample=Buffer.from('sample archive')
  const item={platform:'macos',arch:'arm64',label:'Mac',file:'humanoit-companion-macos-arm64.zip',
    size:sample.length,sha256:createHash('sha256').update(sample).digest('hex')}
  const save=(...downloads)=>writeFile(join(root,'manifest.json'),JSON.stringify({protocol:1,downloads}))
  await save({...item,private:'ignored'})
  await writeFile(join(root,item.file),sample)
  await build()
  assert.deepEqual(manifest().downloads,[item])
  assert.deepEqual(emitted.get('companion/'+item.file),sample)
  assert.equal(emitted.size,2)
  await save(item,item)
  await assert.rejects(build(),/Unexpected/)
  await save({...item,file:'../private.txt'})
  await assert.rejects(build(),/Unexpected/)
  await save(item)
  await writeFile(join(root,item.file),'altered source')
  await assert.rejects(build(),/Invalid companion archive/)
  if(process.platform!=='win32'){
    await rm(join(root,item.file))
    await symlink(join(root,'private.txt'),join(root,item.file))
    await assert.rejects(build(),/Unexpected companion path/)
  }
})

test('the restart checksum in a release must match the installed entry point',async t=>{
  const root=await realpath(await mkdtemp(join(tmpdir(),'humanoit-downloads-')))
  t.after(()=>rm(root,{recursive:true,force:true}))
  const installer=Buffer.from('test installer')
  const bytes=zipSync({'Humanoit Companion/install.mjs':installer})
  const sha256=createHash('sha256').update(bytes).digest('hex')
  const file='humanoit-companion-cli-'+sha256.slice(0,16)+'.zip'
  await writeFile(join(root,file),bytes)
  const build=async installerSha256=>{
    const item={platform:'cli',arch:'any',label:'Node.js',size:bytes.length,file,sha256,installerSha256}
    await writeFile(join(root,'manifest.json'),JSON.stringify({protocol:1,downloads:[item]}))
    await companionDownloads(({fileName,source})=>{
      if(fileName.endsWith('json'))assert.deepEqual(JSON.parse(source).downloads,[item])
    },root)
  }
  await build(createHash('sha256').update(installer).digest('hex'))
  await assert.rejects(build('f'.repeat(64)),/entry point/)
  await assert.rejects(build('unknown'),/restart checksum/)
})
