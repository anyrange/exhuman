import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdir,mkdtemp,readFile,rm,symlink,writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {dirname,join} from 'node:path'
import {setTimeout as delay} from 'node:timers/promises'
import {safeHairService} from '../../services/safe-hair.mjs'

const jpeg=id=>'data:image/jpeg;base64,'+Buffer.from([255,216,255,id]).toString('base64')

test('a missing local runtime is optional and invalid inputs never reach a worker',async()=>{
  const service=safeHairService('missing-safe-hair-runtime')
  assert.equal(service.available,false)
  await assert.rejects(service.start({image:jpeg(1)}),/HUMANOIT_SAFE_HAIR_HOME/)
  await assert.rejects(service.poll({task:'../../file'}),/Unknown or expired/)
  for(const image of [null,{},'https://example.invalid/photo.jpg','data:image/png;base64,/9j/',
    'data:image/jpeg;base64,AA==',jpeg(1)+'?','data:image/jpeg;base64,'+'a'.repeat(16*1024*1024+4)]){
    await assert.rejects(service.start({image}),/JPEG or PNG/)
  }
})

// Exercise the actual child process boundary without distributing or loading any models.
test('local jobs deduplicate, reject overlap, clean up and return a bounded binary cache',
  {skip:process.platform==='win32',timeout:15000},async t=>{
    const home=await mkdtemp(join(tmpdir(),'safe-hair-test-'))
    t.after(()=>rm(home,{recursive:true,force:true}))
    // The extensionless test executable also runs when TMPDIR is inside this ES module project.
    await writeFile(join(home,'package.json'),JSON.stringify({type:'commonjs'}))
    for(const path of [
      'local-model/infer_local.py','local-model/refine_fast.py','model/source/SAFE-Hair/safe_hair/wild.py',
      'features/offline_dino.py','features/dinov2/models/vision_transformer.py',
      'assets/safehair_hair20k.pt','assets/curl_bank.npz','assets/usc_template.npz','assets/usc_template_landmarks.npz',
      'assets/face_landmarker.task','assets/face-parsing/config.json','assets/face-parsing/preprocessor_config.json',
      'assets/face-parsing/model.safetensors',
    ]){
      await mkdir(join(home,dirname(path)),{recursive:true})
      await writeFile(join(home,path),'fixture')
    }
    await mkdir(join(home,'env/.venv/bin'),{recursive:true})
    await symlink(process.execPath,join(home,'env/.venv/bin/node'))
    await writeFile(join(home,'env/.venv/bin/python'),`#!/usr/bin/env node
const fs=require('node:fs')
fs.writeFileSync(process.argv.at(-1)+'/scratch',process.cwd())
const id=fs.readFileSync('portrait')[3]
if(id===0){
  console.log(JSON.stringify({stage:'error',message:'No face detected.'}))
  process.exitCode=2
}else{
  console.log(JSON.stringify({stage:'export',message:'Exporting',edge:-131}))
  const enhanced=id>=6&&process.env.HUMANOIT_HAIR_PIGMENT==='1'
  const n=enhanced?480:1,legacy=16+n*(4+48*12)
  const out=Buffer.alloc(legacy+(enhanced?20+2*n:0))
  out.writeUInt32LE(n,0)
  out.writeUInt32LE(48,4)
  out.writeUInt32LE(0x123456,8)
  out.writeUInt32LE(0x31464853,12)
  for(let i=0;i<n;i++)out.writeUInt32LE(id+i,16+4*i)
  if(enhanced){
    out.writeUInt32LE(id===6?0x31474950:0x32474950,legacy)
    out.writeUInt32LE(0xe5cfbe,legacy+4)
    out.writeUInt32LE(0x33261b,legacy+8)
    out.writeUInt16LE(n,legacy+16)
    out[legacy+18]=18
    out[legacy+19]=24
    for(let i=0;i<n;i++)out[legacy+20+i*2]=18
  }
  fs.writeFileSync('strands.bin',out)
}
`,{mode:0o700})
    const service=safeHairService(home)
    assert.equal(service.available,true)
    assert.equal(service.setupStatus.pigment,1)
    const start=id=>service.start({image:jpeg(id)})
    async function result(ticket){
      while(true){
        const state=await service.poll(ticket)
        if(Buffer.isBuffer(state))return state
        assert.ok(state.stage&&state.message)
        await delay(10)
      }
    }
    const first=await start(1)
    assert.deepEqual(await start(1),first)
    await assert.rejects(start(2),/already running/)
    const bytes=await result(first)
    assert.equal(bytes.readUInt32LE(16),1)
    assert.equal(bytes.edge,-131)
    assert.equal(await result(await start(1)),bytes)
    assert.equal(await result({...first,pigment:1}),bytes)
    const failed=await start(0)
    await assert.rejects(result(failed),/No face detected/)
    const scratch=await readFile(join(home,'scratch'),'utf8')
    await assert.rejects(readFile(join(scratch,'portrait')),{code:'ENOENT'})
    const retry=await start(0)
    assert.notEqual(retry.task,failed.task)
    await assert.rejects(result(retry),/No face detected/)
    for(const id of [2,3,4,5])await result(await start(id))
    await assert.rejects(service.poll(first),/expired/)
    // Two editor versions can resume the same solve in either order.
    const ticket=await start(6),legacy=16+480*(4+48*12)
    const plain=await result(ticket)
    const full=await result({...ticket,pigment:1})
    assert.equal(full.length,legacy+20+2*480)
    assert.equal(full.readUInt32LE(legacy),0x31474950)
    assert.deepEqual(await start(6),ticket)
    for(const pigment of [undefined,0,2,true,'1']){
      const old=await result({...ticket,pigment})
      assert.equal(old.edge,-131)
      assert.equal(old.length,legacy)
      assert.deepEqual(old,plain)
      assert.ok(old.equals(full.subarray(0,legacy)))
    }
    assert.equal((await result({...ticket,pigment:1})).edge,-131)
    await assert.rejects(result(await start(7)),/SAFE-Hair failed/)
  })

test('the package bridge accepts only a portrait and a finite strand result in its own scratch directory',async t=>{
  const {readPortrait,writePortrait,readStrandResult}=await import('../../services/safe-hair-package.mjs')
  const home=await mkdtemp(join(tmpdir(),'hair package scratch '))
  t.after(()=>rm(home,{recursive:true,force:true}))
  const service=safeHairService(home)
  await assert.rejects(service.start({image:jpeg(1),output:'custom'}),/portrait/)
  const portrait=readPortrait(jpeg(1))
  await writePortrait(home,portrait)
  await assert.rejects(writePortrait(home,readPortrait(jpeg(2))),{code:'EEXIST'})
  assert.deepEqual(await readFile(join(home,'portrait')),portrait)
  const path=join(home,'strands.bin')
  const data=Buffer.alloc(16+2*4+2*48*3*4)
  data.writeUInt32LE(2,0)
  data.writeUInt32LE(48,4)
  data.writeUInt32LE(0x31464853,12)
  data.writeUInt32LE(1,20)
  const good=Buffer.from(data)
  await writeFile(path,data)
  assert.deepEqual(await readStrandResult(home),data)
  for(const corrupt of [
    b=>b.writeUInt32LE(0,20),b=>b.writeUInt32LE(0x1000000,8),
    b=>b.writeFloatLE(Infinity,24),b=>b.writeFloatLE(NaN,b.length-4),b=>b.writeFloatLE(5001,24)
  ]){
    const copy=Buffer.from(good)
    corrupt(copy)
    await writeFile(path,copy)
    await assert.rejects(readStrandResult(home),/Invalid SAFE-Hair export/)
  }
  if(process.platform!=='win32'){
    await rm(path)
    await symlink(join(home,'portrait'),path)
    await assert.rejects(readStrandResult(home),/Invalid SAFE-Hair export/)
  }
})
