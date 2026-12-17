import assert from 'node:assert/strict'
import {test} from 'node:test'
import {gunzipSync} from 'node:zlib'
import {tmpdir} from 'node:os'
import {join,resolve} from 'node:path'
import {copyFile,mkdir,mkdtemp,readFile,readdir,rm,symlink,truncate,writeFile} from 'node:fs/promises'
import {checkMotion,convertMotion} from '../../../setup/character-motion/index.mjs'
import {installCharacter} from '../../../setup/character-install.mjs'
import {managedFolder} from '../../../setup/character-catalog.mjs'
import recipe from '../../../setup/character-motion/recipe.json' with {type:'json'}
import pins from '../../../setup/character-pins.json' with {type:'json'}
import files from '../../../setup/pack-files.json' with {type:'json'}
import {readMountedFile,validate} from '../../../setup/package-store.mjs'
import {parseTable} from '../../src/platform/table.js'

const group=pins.groups.motion

async function stage(t){
  const dir=await mkdtemp(join(tmpdir(),'humanoit-motion-'))
  t.after(()=>rm(dir,{recursive:true,force:true}))
  const outputs=Object.fromEntries(group.outputs.map((key,i)=>[key,join(dir,'file-'+i)]))
  return {dir,outputs}
}

test('standing motion uses only seven pinned files and four catalogued outputs',()=>{
  assert.deepEqual(group.inputs.map(name=>pins.inputs[name].path),recipe.inputs)
  assert.deepEqual(group.outputs,recipe.outputs)
  assert.equal(new Set(group.inputs).size,7)
  assert.equal(new Set(group.outputs).size,4)
  for(const name of group.inputs)assert.match(pins.inputs[name].sha256,/^[a-f0-9]{64}$/)
  for(const key of group.outputs)assert.equal(files[key].group,'character')
})

test('motion sources must be regular files of the expected size',async t=>{
  const {dir,outputs}=await stage(t)
  const [first]=group.inputs,path=join(dir,'first'),link=join(dir,'link')
  const run=input=>convertMotion({outputs,sources:{[first]:input}})
  await assert.rejects(run(undefined),/Missing motion input/)
  await assert.rejects(run('relative'),/Missing motion input/)
  await writeFile(path,'short')
  await assert.rejects(run(path),/Incompatible motion input/)
  await truncate(path,pins.inputs[first].bytes)
  await symlink(path,link,'file')
  await assert.rejects(run(link),/Incompatible motion input/)
  assert.deepEqual((await readdir(dir)).sort(),['first','link'])
})

test('cancellation and invalid motion destinations preserve existing files',async t=>{
  const {dir,outputs}=await stage(t)
  const signal=AbortSignal.abort()
  await assert.rejects(checkMotion({signal}),{name:'AbortError'})
  await assert.rejects(convertMotion({outputs,signal}),{name:'AbortError'})
  const [first,last]=group.outputs
  await assert.rejects(convertMotion({outputs:{...outputs,[last]:outputs[first]}}),/distinct motion staging/)
  await writeFile(outputs[first],'saved')
  await assert.rejects(convertMotion({outputs}),/distinct motion staging/)
  assert.equal(await readFile(outputs[first],'utf8'),'saved')
  assert.equal((await readdir(dir)).length,1)
})

// Local, authorized source directory or JSON basename-to-path map. No network.
const fixture=process.env.HUMANOIT_MOTION_TEST_INPUTS
async function inputs(){
  return fixture.endsWith('.json')?JSON.parse(await readFile(fixture,'utf8')):
    Object.fromEntries(group.inputs.map(name=>[name,resolve(fixture,name)]))
}

test('the standing clip and its three tables match the installed editor format',
  {skip:!fixture},async t=>{
    const {dir,outputs}=await stage(t)
    const sources=await inputs()
    const status=await checkMotion()
    assert.ok(status.available,status.reason)
    const [first]=group.inputs,bad=join(dir,'bad')
    await writeFile(bad,'')
    await truncate(bad,pins.inputs[first].bytes)
    await assert.rejects(convertMotion({sources:{...sources,[first]:bad},outputs}),/motion conversion failed/)
    assert.deepEqual(await readdir(dir),['bad'])
    const events=[]
    await convertMotion({sources,outputs,progress:message=>events.push(message)})
    assert.ok(events.length>=2)
    const tables={}
    let clip
    for(const key of group.outputs){
      const bytes=validate(await readFile(outputs[key]),files[key])
      if(key.endsWith('.fmo'))clip=gunzipSync(bytes)
      else tables[key]=parseTable(key,bytes.toString())
    }
    assert.equal(clip.toString('ascii',0,4),'FMO1')
    const meta=JSON.parse(clip.toString('utf8',8,8+clip.readUInt32LE(4)))
    const {Idle}=tables['Tables/motion/sequence-index.json']
    assert.equal(meta.id,'Idle')
    assert.equal(meta.body.frames,1360)
    assert.equal(meta.face.frames,2720)
    for(const key of ['body','face'])assert.equal(Idle[key].sha1,meta[key].sha1)
    assert.equal(tables['Tables/motion/catalog.json'].clips.Idle.sha256,files['Runtime/motion/Idle.fmo'].sha256)
    assert.equal(tables['Tables/motion/retarget-data.js'].profile.source.length,64)
  })

test('a cancelled package can be retried and reused offline without a prepared character',
  {skip:!fixture},async t=>{
    const {dir}=await stage(t),sources=await inputs()
    const pack=join(dir,'empty'),root=join(dir,'local'),base=join(root,managedFolder)
    const cache=join(base,'sources')
    await mkdir(pack)
    await mkdir(cache,{recursive:true})
    for(const name of group.inputs)await copyFile(sources[name],join(cache,pins.inputs[name].sha256))
    const install=(signal,progress)=>installCharacter('motion',{
      root,pack,signal,progress,receivePack:()=>assert.fail('Unexpected download')
    })
    const abort=new AbortController()
    await assert.rejects(install(abort.signal,event=>{
      if(event.message?.includes('Checking the clip'))abort.abort()
    }),{name:'AbortError'})
    assert.deepEqual(await readdir(base),['sources'])
    const signal=new AbortController().signal
    await install(signal,()=>{})
    await rm(cache,{recursive:true})
    for(const key of group.outputs)await readMountedFile(key,pack,root)
    const repeated=[]
    await install(signal,event=>repeated.push(event))
    assert.equal(repeated.length,1)
    assert.deepEqual(await readdir(pack),[])
  })
