import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdir,mkdtemp,readFile,readdir,rm,writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {dirname,join} from 'node:path'
import {probes} from '../../services/character-maps/bake.mjs'
import {checkMaps,convertMaps} from '../../services/character-maps/index.mjs'
import {characterPackages} from '../../services/character-catalog.mjs'
import {installCharacter} from '../../services/character-install.mjs'
import {readMountedFile} from '../../services/package-store.mjs'

const bodyKey='Runtime/epic/form-v1.bin'
const keys=['Runtime/studio/epic.ao','Runtime/studio/epic.skin']
const fixture=process.env.HUMANOIT_TEST_MAPS_BODY

async function sandbox(t){
  const dir=await mkdtemp(join(tmpdir(),'humanoit-maps-test-'))
  t.after(()=>rm(dir,{recursive:true,force:true}))
  const outputs=Object.fromEntries(keys.map(key=>[key,join(dir,key)]))
  return {dir,outputs,pack:join(dir,'pack'),root:join(dir,'models')}
}

test('skin shading requires a verified body and no additional downloads',async t=>{
  const {sources,outputs,bytes}=characterPackages.maps
  assert.deepEqual(sources,[])
  assert.deepEqual(outputs,keys)
  assert.equal(bytes,0)
  const {pack,root,dir}=await sandbox(t)
  const signal=new AbortController().signal
  await assert.rejects(installCharacter('maps',{pack,root,signal,progress:()=>{}}),/body model/i)
  assert.deepEqual(await readdir(dir),[])
})

test('portable shading finds the nearest surfaces on both sides of a vertex',async()=>{
  assert.deepEqual(await checkMaps(),{available:true})
  const points=[0,0,0],indices=[]
  // Triangles span the entire sampling cone. The closest surface is 1 mm
  // above the origin for occlusion and 3 mm below it for skin thickness.
  for(const y of [.002,-.003,.001,-.004,.008,.013,.017,.025,.009,-.018]){
    const i=points.length/3
    points.push(-1,y,-1,1,y,-1,0,y,1)
    indices.push(i,i+1,i+2)
  }
  const p=new Float32Array(points),triangles=new Uint32Array(indices)
  const normals=Float32Array.from(points,(_,i)=>i%3===1?1:0)
  const ao=await probes(p,normals,triangles,false)
  const skin=await probes(p,normals,triangles,true)
  assert.deepEqual([...ao.subarray(0,2)],[1,13])
  assert.equal(skin[1],Math.round(255*3/32))
})

test('the map converter rejects a corrupt body and never replaces a staged file',async t=>{
  const {dir,outputs}=await sandbox(t)
  const body=Buffer.from('not a body')
  await assert.rejects(convertMaps({body,outputs}),/checksum/)
  assert.deepEqual(await readdir(dir),[])
  await assert.rejects(convertMaps({body,outputs:{...outputs,[keys[1]]:outputs[keys[0]]}}),/distinct/)
  await mkdir(dirname(outputs[keys[1]]),{recursive:true})
  await writeFile(outputs[keys[1]],'existing')
  await assert.rejects(convertMaps({body,outputs}),/new, distinct/)
  assert.equal(await readFile(outputs[keys[1]],'utf8'),'existing')
})

test('cancellation stops the shading tool before checking or creating files',async t=>{
  const {dir,outputs}=await sandbox(t)
  const controller=new AbortController(),{signal}=controller
  await assert.rejects(convertMaps({outputs,signal,progress:()=>controller.abort()}),{name:'AbortError'})
  await assert.rejects(checkMaps({signal}),{name:'AbortError'})
  assert.deepEqual(await readdir(dir),[])
})

test('an isolated offline bake matches the original map hashes and reuses both files',
  {skip:!fixture&&'Set HUMANOIT_TEST_MAPS_BODY to a verified form-v1.bin'},async t=>{
    const {dir,pack,root,outputs}=await sandbox(t)
    const body=await readFile(fixture),path=join(pack,bodyKey)
    await mkdir(dirname(path),{recursive:true})
    await writeFile(path,body,{mode:0o600})
    const controller=new AbortController()
    await assert.rejects(convertMaps({body,outputs,signal:controller.signal,progress:message=>{
      if(message.includes('occlusion'))setImmediate(()=>controller.abort())
    }}),{name:'AbortError'})
    assert.deepEqual(await readdir(dir),['pack'])
    const messages=[]
    const config={pack,root,signal:new AbortController().signal,
      progress:({message})=>messages.push(message),receivePack:()=>assert.fail('Unexpected download')}
    await installCharacter('maps',config)
    for(const key of keys)assert.equal((await readMountedFile(key,pack,root)).length,108824)
    assert.ok(messages.some(message=>message.includes('occlusion')))
    assert.ok(messages.some(message=>message.includes('thickness')))
    messages.length=0
    await installCharacter('maps',config)
    assert.equal(messages.length,1)
    assert.deepEqual(await readFile(path),body)
  })
