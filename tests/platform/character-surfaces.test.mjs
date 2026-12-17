import test from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {mkdtemp,mkdir,readFile,readdir,rm,symlink,writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {basename,dirname,join,resolve} from 'node:path'
import {checkSurfaces,convertSurfaces} from '../../services/character-surfaces/index.mjs'
import recipe from '../../services/character-surfaces/recipe.json' with {type:'json'}
import files from '../../services/pack-files.json' with {type:'json'}
import pins from '../../services/character-pins.json' with {type:'json'}

const names=recipe.inputs.map(path=>basename(path))
const outputPaths=dir=>Object.fromEntries(recipe.outputs.map(key=>[key,join(dir,key)]))
async function sandbox(t){
  const dir=await mkdtemp(join(tmpdir(),'humanoit-test-surfaces-'))
  t.after(()=>rm(dir,{force:true,recursive:true}))
  return dir
}

test('the surface recipe covers only the pinned eye, makeup and head-material files',()=>{
  const expected=Object.keys(files).filter(key=>/^Runtime\/epic\/(eyes|head-material|makeup)\//.test(key)
    ||key==='Tables/portrait/head-textures.json')
  assert.equal(new Set(names).size,86)
  assert.equal(names.length,86)
  assert.deepEqual(recipe.inputs,names.map(name=>pins.inputs[name].path))
  assert.deepEqual([...recipe.outputs].sort(),expected.sort())
  assert.equal(recipe.outputs.length,84)
  assert.deepEqual([...pins.groups.surfaces.inputs].sort(),[...names].sort())
  assert.deepEqual([...pins.groups.surfaces.outputs].sort(),expected)
  for(const key of names){
    assert.match(key,/\.(png|uasset)$/i)
    assert.match(pins.inputs[key].sha256,/^[0-9a-f]{64}$/)
    assert.ok(pins.inputs[key].bytes>0)
  }
})

test('missing, truncated and linked inputs fail before running native conversion',async t=>{
  const dir=await sandbox(t),outputs=outputPaths(dir)
  const key=names[0],file=join(dir,key),link=join(dir,'linked')
  await writeFile(file,'untouched')
  const run=sources=>convertSurfaces({sources,outputs})
  await assert.rejects(run({}),/Missing surface input/)
  await assert.rejects(run({[key]:'relative'}),/Missing surface input/)
  await assert.rejects(run({[key]:file}),/Invalid surface input/)
  await symlink(file,link,'file')
  await assert.rejects(run({[key]:link}),/Invalid surface input/)
  assert.equal(await readFile(file,'utf8'),'untouched')
  assert.deepEqual((await readdir(dir)).sort(),[key,'linked'].sort())
})

test('surface installation rejects ambiguous destinations and respects cancellation before probing',async t=>{
  const dir=await sandbox(t)
  const outputs=outputPaths(dir),[first,second]=recipe.outputs
  outputs[second]=outputs[first]
  await assert.rejects(convertSurfaces({sources:{},outputs}),/distinct staging path/)
  const signal=AbortSignal.abort()
  await assert.rejects(checkSurfaces({signal}),{name:'AbortError'})
  await assert.rejects(convertSurfaces({signal,sources:{},outputs}),{name:'AbortError'})
  assert.deepEqual(await readdir(dir),[])
})

// This opt-in test works with the downloaded input directory. It never
// contacts a publisher or loads executable code from the source folder.
const inputs=process.env.HUMANOIT_SURFACES_TEST_INPUTS
test('licensed surface inputs convert to every installed format with the original SHA-256',
  {skip:!inputs},async t=>{
    const status=await checkSurfaces()
    assert.ok(status.available,status.reason)
    const dir=await sandbox(t)
    const outputs=outputPaths(dir)
    const sources=Object.fromEntries(names.map(name=>[name,resolve(inputs,name)]))
    for(const parent of new Set(Object.values(outputs).map(dirname)))await mkdir(parent,{recursive:true})
    const stages=[]
    await convertSurfaces({sources,outputs,progress:stage=>stages.push(stage)})
    assert.ok(stages.length>=2)
    for(const [key,path] of Object.entries(outputs)){
      const bytes=await readFile(path)
      assert.equal(bytes.length,files[key].bytes,key)
      assert.equal(createHash('sha256').update(bytes).digest('hex'),files[key].sha256,key)
    }
  })
