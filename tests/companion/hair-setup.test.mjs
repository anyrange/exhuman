import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdir,mkdtemp,readFile,readdir,rm,utimes,writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join,dirname} from 'node:path'
import {setTimeout as delay} from 'node:timers/promises'
import {hairPackage,templates,packageVerifier,writeHairReceipt} from '../../services/safe-hair-package.mjs'
import {hairSetup,managedHairHome} from '../../services/safe-hair-setup.mjs'

async function fixture(t){
  const home=await mkdtemp(join(tmpdir(),'Humanoit Hair setup '))
  t.after(()=>rm(home,{recursive:true,force:true}))
  return {home,external:null,unsupported:'',check:()=>true}
}
async function wait(setup,test){
  for(let i=0;i<500;i++){
    const status=setup.status()
    if(test(status))return status
    await delay(10)
  }
  assert.fail(JSON.stringify(setup.status()))
}
const complete=s=>s.state!=='installing'
const accepted={accepted:true,revision:hairPackage.revision}

async function outputs(home){
  await mkdir(join(home,'assets'),{recursive:true})
  for(const path of templates)await writeFile(join(home,path),path)
}

test('setup requires explicit consent, reports real progress and persists only a verified backend',async t=>{
  const options=await fixture(t)
  let finish,count=0
  options.install=async(home,progress)=>{
    count++
    assert.equal(home,options.home)
    progress({message:'Downloading a model',bytes:5,totalBytes:10})
    return new Promise(resolve=>{finish=resolve})
  }
  const setup=hairSetup(options)
  const info=setup.status()
  assert.equal(info.state,'idle')
  assert.ok(info.downloadBytes>1e9)
  assert.ok(info.terms.every(term=>term.url.startsWith('https://')))
  for(const input of [null,{},'yes',{accepted:'true'},{accepted:false},{accepted:true},{...accepted,revision:'stale'},{...accepted,home:'outside'},{...accepted,url:'https://example.com'}])
    assert.throws(()=>setup.start(input),/terms/)
  assert.equal(count,0)
  assert.deepEqual(await readdir(options.home),[])
  assert.equal(setup.start(accepted).state,'installing')
  assert.equal(setup.start(accepted).state,'installing')
  const progress=await wait(setup,s=>s.bytes===5)
  assert.equal(progress.totalBytes,10)
  const second=hairSetup(options)
  assert.equal(second.start(accepted).state,'installing')
  assert.equal(count,1)
  await outputs(options.home)
  finish('metal')
  assert.deepEqual(await wait(setup,complete),{state:'ready',backend:'metal'})
  assert.deepEqual(second.status(),setup.status())
  const receipt=JSON.parse(await readFile(join(options.home,'ready.json')))
  assert.equal(receipt.backend,'metal')
  assert.equal(receipt.revision,hairPackage.revision)
  assert.equal(receipt.hashes.length,2)
  assert.ok(receipt.hashes.every(hash=>/^[a-f0-9]{64}$/.test(hash)))
  assert.equal(second.start(accepted).state,'ready')
  assert.equal(count,1)
  assert.equal(hairSetup({...options,check:()=>false}).status().state,'error')
})

test('incomplete installs are never ready, failures can be retried and stale process locks recover',async t=>{
  const options=await fixture(t)
  let tries=0
  const setup=hairSetup({...options,install:async()=>{
    if(!tries++)throw Error('Failed SHA-256 verification')
    if(tries===2)return 'unrecognized'
    await outputs(options.home)
    return 'cpu'
  }})
  const lock=join(options.home,'install.pid')
  await writeFile(lock,'2147483646')
  await utimes(lock,0,0)
  for(const pattern of [/SHA-256/,/verification/]){
    assert.equal(setup.start(accepted).state,'installing')
    const failure=await wait(setup,complete)
    assert.equal(failure.state,'error')
    assert.match(failure.message,pattern)
    assert.deepEqual(await readdir(options.home),[])
  }
  setup.start(accepted)
  assert.deepEqual(await wait(setup,complete),{state:'ready',backend:'cpu'})
})

test('stopping Companion interrupts the installer and releases the setup lock without publishing readiness',async t=>{
  const options=await fixture(t)
  const controller=new AbortController()
  const setup=hairSetup({...options,signal:controller.signal,install:async(home,progress,signal)=>{
    progress({message:'Downloading'})
    await delay(30000,null,{signal})
    return 'cpu'
  }})
  setup.start(accepted)
  await wait(setup,s=>s.message==='Downloading')
  controller.abort()
  assert.match((await wait(setup,complete)).message,/interrupted/)
  assert.deepEqual(await readdir(options.home),[])
  assert.equal(hairSetup(options).status().state,'idle')
})

test('source and Companion use the per-user runtime unless explicitly configured',async t=>{
  const {home}=await fixture(t)
  const previous=process.env.HUMANOIT_SAFE_HAIR_HOME
  try{
    delete process.env.HUMANOIT_SAFE_HAIR_HOME
    assert.equal(hairSetup().home,managedHairHome())
    assert.equal(hairSetup({home,unsupported:''}).status().state,'idle')
    process.env.HUMANOIT_SAFE_HAIR_HOME=home
    const external=hairSetup()
    assert.equal(external.home,home)
    assert.equal(external.status().state,'unsupported')
  }finally{
    if(previous===undefined)delete process.env.HUMANOIT_SAFE_HAIR_HOME
    else process.env.HUMANOIT_SAFE_HAIR_HOME=previous
  }
  assert.deepEqual(await readdir(home),[])
})

test('manual runtime overrides are read-only and unsupported systems never start installers',async t=>{
  const options=await fixture(t)
  const setup=hairSetup({...options,unsupported:'Unsupported platform'})
  assert.throws(()=>setup.start(accepted),/Unsupported platform/)
  const configured=hairSetup({...options,external:options.home})
  assert.equal(configured.start(accepted).state,'ready')
  const missing=hairSetup({...options,external:options.home,check:()=>false})
  assert.throws(()=>missing.start(accepted),/HUMANOIT_SAFE_HAIR_HOME/)
  assert.deepEqual(await readdir(options.home),[])
})

test('cancel targets an active installation only and retry keeps verified inputs',async t=>{
  const options=await fixture(t)
  const cached=join(options.home,'verified-input')
  let runs=0
  const setup=hairSetup({...options,install:async(home,progress,signal)=>{
    if(++runs===1){
      await writeFile(cached,'keep')
      progress({message:'Building template'})
      await delay(30000,null,{signal})
    }
    await outputs(home)
    return 'cpu'
  }})
  const first=setup.start(accepted)
  assert.ok(first.cancelId)
  await wait(setup,s=>s.message==='Building template')
  assert.throws(()=>setup.start({cancel:'wrong'}),/finished/)
  assert.throws(()=>setup.start({cancel:first.cancelId,other:true}),/terms/)
  assert.equal(setup.start({cancel:first.cancelId}).message,'Stopping setup…')
  assert.match((await wait(setup,complete)).message,/cancelled/)
  assert.deepEqual(await readdir(options.home),['verified-input'])
  const second=setup.start(accepted)
  assert.notEqual(second.cancelId,first.cancelId)
  assert.throws(()=>setup.start({cancel:first.cancelId}),/finished/)
  assert.equal((await wait(setup,complete)).state,'ready')
  assert.equal(await readFile(cached,'utf8'),'keep')
  assert.throws(()=>setup.start({cancel:second.cancelId}),/finished/)
})

test('a missing template prevents publication and a stale receipt requires fresh review',async t=>{
  const options=await fixture(t)
  const setup=hairSetup({...options,install:async()=>'cpu'})
  setup.start(accepted)
  assert.equal((await wait(setup,complete)).state,'error')
  assert.deepEqual(await readdir(options.home),[])
  const receipt=join(options.home,'ready.json')
  await writeFile(receipt,JSON.stringify({backend:'cpu',revision:'old',hashes:[]}))
  assert.equal(hairSetup(options).status().state,'error')
  await writeFile(receipt,JSON.stringify({backend:'cpu'}))
  const existing=hairSetup(options)
  assert.deepEqual(existing.status(),{state:'ready',backend:'cpu'})
  await assert.rejects(existing.prepare(),/integrity/)
  assert.equal(existing.status().state,'error')
  assert.deepEqual(JSON.parse(await readFile(receipt)),{backend:'cpu'})
})

test('a same-size change to a generated template is caught before loading models',async t=>{
  const {home}=await fixture(t)
  const {hairAssets}=await import('../../services/safe-hair-assets.mjs')
  const signal=new AbortController().signal
  // Only local placeholders. A template mismatch fails before publisher inputs.
  for(const {path} of hairAssets){
    await mkdir(join(home,dirname(path)),{recursive:true})
    await writeFile(join(home,path),'fixture')
  }
  await outputs(home)
  await writeHairReceipt(home,'metal',signal)
  await writeFile(join(home,templates[0]),'x'.repeat(templates[0].length))
  await assert.rejects(packageVerifier(home)(signal),/Invalid SAFE-Hair template/)
  await outputs(home)
  await assert.rejects(packageVerifier(home)(signal),/Invalid SAFE-Hair source or model/)
})
