import test from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {mkdtemp,readFile,readdir,rm,symlink,truncate,writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {basename,join,resolve} from 'node:path'
import {checkDna,checkHandles,convertDna,convertHandles} from '../../../setup/character-dna/index.mjs'
import dna from '../../../setup/character-dna/recipe.json' with {type:'json'}
import handles from '../../../setup/character-dna/handles.json' with {type:'json'}
import pins from '../../../setup/character-pins.json' with {type:'json'}
import files from '../../../setup/pack-files.json' with {type:'json'}

async function stage(t,recipe){
  const dir=await mkdtemp(join(tmpdir(),'humanoit-dna-test-'))
  t.after(()=>rm(dir,{recursive:true,force:true}))
  const outputs=Object.fromEntries(recipe.outputs.map((key,i)=>[key,join(dir,String(i))]))
  return {dir,outputs}
}

for(const [id,recipe,check,convert,inputs] of [
  ['dna',dna,checkDna,convertDna,process.env.HUMANOIT_DNA_TEST_INPUTS],
  ['handles',handles,checkHandles,convertHandles,process.env.HUMANOIT_HANDLES_TEST_INPUTS]
]){
  const names=recipe.inputs.map(path=>basename(path))

  test(id+' converts only the declared publisher inputs to the matching pack keys',()=>{
    const spec=pins.groups[id]
    assert.equal(names.length,id==='dna'?10:5)
    assert.equal(new Set(names).size,names.length)
    assert.deepEqual([...names].sort(),[...spec.inputs].sort())
    assert.deepEqual(recipe.inputs,names.map(name=>pins.inputs[name].path))
    assert.equal(recipe.outputs.length,id==='dna'?4:1)
    assert.deepEqual([...recipe.outputs].sort(),[...spec.outputs].sort())
    for(const key of recipe.outputs)assert.equal(files[key].group,'character')
    for(const name of names){
      assert.match(pins.inputs[name].sha256,/^[a-f0-9]{64}$/)
      assert.ok(pins.inputs[name].bytes>0)
    }
  })

  test(id+' rejects invalid inputs and destinations before invoking local tools',async t=>{
    const {dir,outputs}=await stage(t,recipe)
    const key=names[0],source=join(dir,'source'),link=join(dir,'link')
    const run=path=>convert({sources:{[key]:path},outputs})
    await assert.rejects(run(undefined),/Missing .* input/)
    await assert.rejects(run('relative'),/Missing .* input/)
    await writeFile(source,'test')
    await assert.rejects(run(source),/Invalid .* input/)
    await truncate(source,pins.inputs[key].bytes)
    await symlink(source,link,'file')
    await assert.rejects(run(link),/Invalid .* input/)
    const [a,b]=recipe.outputs
    const invalid={...outputs,[a]:b?outputs[b]:'relative'}
    await assert.rejects(convert({sources:{},outputs:invalid}),/distinct staging paths/)
    const signal=AbortSignal.abort()
    await assert.rejects(check({signal}),{name:'AbortError'})
    await assert.rejects(convert({sources:{},outputs,signal}),{name:'AbortError'})
    assert.deepEqual((await readdir(dir)).sort(),['link','source'])
  })

  // Each opt-in directory contains the corresponding publisher basenames.
  // No network requests, editor assets or licensed binaries are included.
  test(id+' recreates the pinned files and rejects equal-length tampering',{skip:!inputs},async t=>{
    const {dir,outputs}=await stage(t,recipe)
    const status=await check()
    assert.ok(status.available,status.reason)
    const sources=Object.fromEntries(names.map(name=>[name,resolve(inputs,name)]))
    const fake=join(dir,'invalid'),first=names[0]
    await writeFile(fake,'tampered')
    await truncate(fake,pins.inputs[first].bytes)
    await assert.rejects(convert({sources:{...sources,[first]:fake},outputs}))
    assert.deepEqual(await readdir(dir),['invalid'])
    const controller=new AbortController()
    await assert.rejects(convert({sources,outputs,signal:controller.signal,
      progress:()=>setImmediate(()=>controller.abort())}),{name:'AbortError'})
    assert.deepEqual(await readdir(dir),['invalid'])
    const messages=[]
    await convert({sources,outputs,progress:message=>messages.push(message)})
    assert.ok(messages.length>=2)
    for(const [key,path] of Object.entries(outputs)){
      const bytes=await readFile(path)
      assert.equal(bytes.length,files[key].bytes,key)
      assert.equal(createHash('sha256').update(bytes).digest('hex'),files[key].sha256,key)
      if(key==='Tables/posing/solver-data.js')assert.ok(bytes.toString().startsWith('export const drivers='))
    }
  })
}

const inputs=process.env.HUMANOIT_DNA_TEST_INPUTS
test('DNA setup rolls back earlier writes when a later output already exists',{skip:!inputs},async t=>{
  const {dir,outputs}=await stage(t,dna)
  const sources=Object.fromEntries(dna.inputs.map(path=>[basename(path),resolve(inputs,basename(path))]))
  const target=outputs[dna.outputs[1]]
  await writeFile(target,'original')
  await assert.rejects(convertDna({sources,outputs}),{code:'EEXIST'})
  assert.deepEqual(await readdir(dir),[basename(target)])
  assert.equal(await readFile(target,'utf8'),'original')
})
