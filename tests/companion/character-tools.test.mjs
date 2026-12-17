import assert from 'node:assert/strict'
import {execFile} from 'node:child_process'
import {mkdtemp,readFile,readdir,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {promisify} from 'node:util'
import test from 'node:test'
import {pythonTargets} from '../../services/managed-python.mjs'
import {setupCharacterTools,checkCharacterTools} from '../../services/character-tools/setup.mjs'
import {installCharacter} from '../../services/character-install.mjs'

const run=promisify(execFile)
const cli=fileURLToPath(new URL('../../services/character-tools/setup.mjs',import.meta.url))
async function sandbox(t){
  const dir=await mkdtemp(join(tmpdir(),'character tools '))
  t.after(()=>rm(dir,{recursive:true,force:true,maxRetries:3}))
  return dir
}

test('character tools pin CPython 3.12 binary wheels and never request CUDA or the optional hair environment',async()=>{
  const platforms={'darwin-arm64':'arm64','darwin-x64':'x86_64','win32-x64':'win_amd64','linux-x64':'x86_64'}
  for(const [platform,suffix] of Object.entries(platforms)){
    const target=pythonTargets[platform]
    assert.match(target.sha256,/^[a-f0-9]{64}$/)
    assert.ok(target.size>0)
    const lock=new URL('../../services/character-tools/'+target.wheels+'.txt',import.meta.url)
    const names=[]
    for(const item of (await readFile(lock,'utf8')).trim().split(/\r?\n/)){
      assert.match(item,/^https:\/\/files\.pythonhosted\.org\/packages\/\S+\.whl --hash=sha256:[a-f0-9]{64}$/)
      const wheel=new URL(item.split(' ')[0]).pathname.split('/').at(-1)
      assert.match(wheel,/-cp312-cp312-/)
      assert.ok(wheel.endsWith(suffix+'.whl'))
      names.push(wheel.split('-')[0])
    }
    assert.deepEqual(names,['numpy','scipy','pillow',...platform==='win32-x64'?['msvc_runtime']:[]])
  }
})

test('CLI diagnostics stay offline and reject invalid commands and bad overrides without writing',async t=>{
  const home=await sandbox(t)
  const env={HOME:home,USERPROFILE:home,SystemRoot:process.env.SystemRoot,PATH:process.env.PATH}
  await assert.rejects(run(process.execPath,[cli,'--check'],{env}),/missing or incomplete|Automatic Python setup/)
  await assert.rejects(run(process.execPath,[cli,'--install','--other'],{env}),/Use setup.mjs/)
  env.HUMANOIT_CHARACTER_PYTHON='relative'
  await assert.rejects(run(process.execPath,[cli,'--install','--with-decoder'],{env}),/absolute Python path/)
  assert.deepEqual(await readdir(home),[])
})

test('tool checks and setup respect cancellation before any filesystem or network operation',async()=>{
  const signal=AbortSignal.abort()
  for(const call of [setupCharacterTools,checkCharacterTools]){
    await assert.rejects(call({signal,withDecoder:true}),{name:'AbortError'})
  }
})

test('failed converter prerequisite stops a reviewed setup before the first character download',async t=>{
  const root=await sandbox(t),events=[]
  await assert.rejects(installCharacter('body',{
    root,pack:root,signal:new AbortController().signal,progress:event=>events.push(event),
    receivePack:()=>assert.fail('must not download'),
    async prepareTools({progress}){
      progress({message:'Checking character conversion tools'})
      throw Error('prerequisite failure')
    }
  }),/prerequisite failure/)
  assert.deepEqual(events.at(-1),{message:'Checking character conversion tools',bytes:0})
  assert.deepEqual(await readdir(root),[])
})

test('truncated installer cannot publish an interpreter or reach the optional decoder',async t=>{
  const root=await sandbox(t)
  const code=`
    import {setupCharacterTools} from './services/character-tools/setup.mjs'
    globalThis.fetch=async url=>{
      if(!url.startsWith('https://github.com/astral-sh/uv/'))throw Error('Unexpected request')
      return new Response('truncated')
    }
    await setupCharacterTools({withDecoder:true})
  `
  await assert.rejects(run(process.execPath,['--input-type=module','--eval',code],{
    cwd:fileURLToPath(new URL('../..',import.meta.url)),env:{
      HOME:root,USERPROFILE:root,SystemRoot:process.env.SystemRoot,HUMANOIT_PACKAGES_ROOT:root
    }
  }),/integrity check|Automatic Python setup/)
  for(const folder of await readdir(root)){
    assert.match(folder,/^character-tools-[a-f0-9]{16}$/)
    assert.deepEqual(await readdir(join(root,folder)),[])
  }
})
