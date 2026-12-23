import test from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {copyFile,mkdir,mkdtemp,readFile,readdir,rm,truncate,writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {basename,join,resolve} from 'node:path'
import {checkMaterials,convertMaterials} from '../../../setup/character-materials/index.ts'
import {installCharacter} from '../../../setup/character-install.ts'
import {generatedKeys,managedFolder} from '../../../setup/character-catalog.ts'
import {readMountedFile} from '../../../setup/package-store.ts'
import recipe from '../../../setup/character-materials/recipe.json' with {type:'json'}
import files from '../../../setup/pack-files.json' with {type:'json'}
import pins from '../../../setup/character-pins.json' with {type:'json'}

const paths=[...recipe.inputs,...recipe.direct]
const names=paths.map(path=>basename(path))

async function staging(t){
  const root=await mkdtemp(join(tmpdir(),'exhuman-materials-'))
  t.after(()=>rm(root,{recursive:true,force:true}))
  return {root,outputs:Object.fromEntries(recipe.outputs.map(key=>[key,join(root,basename(key))]))}
}

test('material recipe agrees with the installed catalog and private table mounts',()=>{
  assert.equal(new Set(names).size,35)
  assert.equal(recipe.direct.length,8)
  assert.deepEqual(names,pins.groups.materials.inputs)
  for(const [i,name] of names.entries()){
    const entry=pins.inputs[name]
    assert.equal(entry.path,paths[i])
    assert.equal(Boolean(entry.direct),recipe.direct.includes(entry.path))
    assert.match(entry.sha256,/^[0-9a-f]{64}$/)
    assert.ok(entry.bytes>0)
  }
  assert.deepEqual(recipe.outputs,pins.groups.materials.outputs)
  assert.equal(new Set(recipe.outputs).size,6)
  for(const key of recipe.outputs){
    assert.equal(generatedKeys.get(key),'materials')
    assert.equal(files[key].group,'character')
    assert.match(files[key].sha256,/^[0-9a-f]{64}$/)
  }
})

test('material staging refuses ambiguous paths and incomplete inputs before probing Python',async t=>{
  const {root,outputs}=await staging(t)
  const [first,second]=recipe.outputs
  await assert.rejects(convertMaterials({sources:{},outputs:{...outputs,[first]:outputs[second]}}),/distinct staging/)
  await assert.rejects(convertMaterials({sources:{},outputs:{...outputs,[first]:'relative'}}),/distinct staging/)
  await assert.rejects(convertMaterials({sources:{},outputs}),/Missing material input/)
  const input=join(root,names[0])
  await writeFile(input,'truncated')
  await assert.rejects(convertMaterials({sources:{[names[0]]:input},outputs}),/Invalid material input/)
  assert.deepEqual(await readdir(root),[names[0]])
})

test('cancelling a material install prevents tool discovery and conversion',async()=>{
  const signal=AbortSignal.abort()
  await assert.rejects(checkMaterials({signal}),{name:'AbortError'})
  await assert.rejects(convertMaterials({signal}),{name:'AbortError'})
})

test('a substituted material of the expected size fails before any table is created',async t=>{
  const {root,outputs}=await staging(t)
  const sources={}
  for(const name of names){
    const path=join(root,name)
    await writeFile(path,'')
    await truncate(path,pins.inputs[name].bytes)
    sources[name]=path
  }
  await assert.rejects(convertMaterials({sources,outputs}),/checksum mismatch/)
  assert.deepEqual((await readdir(root)).sort(),[...names].sort())
})

// Opt in with a directory of original input files, named as in the recipe.
// No network is required and the source directory is read only.
const inputs=process.env.EXH_MATERIALS_TEST_INPUTS
test('a conflicting table preserves existing files and discards the partial batch',{skip:!inputs},async t=>{
  const {root,outputs}=await staging(t)
  const sources=Object.fromEntries(names.map(name=>[name,resolve(inputs,name)]))
  const occupied=outputs[recipe.outputs.at(-1)]
  await writeFile(occupied,'previous')
  await assert.rejects(convertMaterials({sources,outputs}),{code:'EEXIST'})
  assert.equal(await readFile(occupied,'utf8'),'previous')
  assert.deepEqual(await readdir(root),[basename(occupied)])
})

test('cached sources rebuild all six exact material tables and a second install reuses them',
  {skip:!inputs},async t=>{
    const {root}=await staging(t)
    const pack=join(root,'empty'),cache=join(root,managedFolder,'sources')
    await mkdir(cache,{recursive:true})
    for(const name of names)await copyFile(resolve(inputs,name),join(cache,pins.inputs[name].sha256))
    const events=[]
    const install=()=>installCharacter('materials',{
      pack,root,signal:new AbortController().signal,progress:event=>events.push(event),
      receivePack:()=>assert.fail('unexpected network request')
    })
    await install()
    assert.ok(events.length>1)
    for(const key of recipe.outputs){
      const data=await readMountedFile(key,{pack,packages:root})
      assert.equal(data.length,files[key].bytes,key)
      assert.equal(createHash('sha256').update(data).digest('hex'),files[key].sha256,key)
    }
    await rm(cache,{recursive:true})
    events.length=0
    await install()
    assert.equal(events.length,1)
  })
