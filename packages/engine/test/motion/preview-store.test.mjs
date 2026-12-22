import {test} from 'node:test'
import assert from 'node:assert/strict'
import {previewKey} from '../../src/motion/preview-store.ts'

test('saved loop fingerprints ignore property order and react to changes in fit, motion, cloth or hair',async()=>{
  const input={body:{engine:'epic',triangles:new Uint32Array([0,1,2])},
    model:{restPositions:new Float32Array(9),head:{anchor:new Float32Array(9)}},
    state:{dynamics:{legs:40,arms:20}},items:[{id:'skirt',pattern:{spacing:27}}],
    groom:{settings:{hold:40},src:new Float32Array(72)},template:'standard'}
  const before=await previewKey(input,{travel:1})
  const same=structuredClone(input)
  same.state.dynamics={arms:20,legs:40}
  assert.equal(before,await previewKey(same,{travel:1}))
  assert.notEqual(before,await previewKey(same,{travel:.72}))
  for(const change of [
    a=>a.model.restPositions[1]=.002,a=>a.model.head.anchor[0]=.01,
    a=>a.state.dynamics.legs++,a=>a.items[0].pattern.spacing++,
    a=>a.groom.src[3]=.1,a=>a.groom.settings.hold++
  ]){
    const next=structuredClone(input)
    change(next)
    assert.notEqual(before,await previewKey(next,{travel:1}))
  }
})

test('a changed source or lockfile invalidates cached motion with identical outfit settings',async t=>{
  const {sourceHash,inputs}=await import('../../source-hash.mjs')
  const {mkdtemp,mkdir,rm,writeFile}=await import('node:fs/promises')
  const {dirname,join}=await import('node:path')
  const {tmpdir}=await import('node:os')
  const root=await mkdtemp(join(tmpdir(),'exh-source-hash-'))
  t.after(()=>rm(root,{recursive:true,force:true}))
  const write=async(path,text)=>{
    await mkdir(dirname(join(root,path)),{recursive:true})
    await writeFile(join(root,path),text)
  }
  // Folders hold one source; the other inputs are files themselves.
  for(const path of inputs)await write(/\.\w+$/.test(path)?path:path+'/a.ts','one')
  const before=sourceHash(root)
  assert.equal(before,sourceHash(root))
  await write('packages/setup/node_modules/dependency.js','not a source')
  assert.equal(before,sourceHash(root))
  const input={body:{engine:'epic'},model:{head:{}},state:{},items:[{type:'ribbon'}],bakeVersion:before}
  const key=await previewKey(input,{})
  assert.equal(key,await previewKey({...input,rebuild:true},{}),'manual rebuild must replace the same entry')
  for(const path of ['packages/engine/src/a.ts','pnpm-lock.yaml']){
    await write(path,'two')
    const bakeVersion=sourceHash(root)
    assert.notEqual(before,bakeVersion)
    assert.notEqual(key,await previewKey({...input,bakeVersion},{}))
    await write(path,'one')
  }
  assert.equal(before,sourceHash(root))
})
