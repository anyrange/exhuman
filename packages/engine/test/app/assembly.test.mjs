import test from 'node:test'
import assert from 'node:assert/strict'
import {strFromU8,zipSync} from 'fflate'
import {project} from '../../src/app/models.js'
import {assemblyIncludesProject,assemblyProjectFiles,projectFiles,readProject} from '../../src/app/storage.js'

test('the assembly reopens on the same editable shape without the generated rig or its payloads',async()=>{
  const state=project('asian')
  state.rig={version:1,mode:'shapes',signature:'d'.repeat(64)}
  state.attachments={
    rigBody:{id:'a'.repeat(64),name:'body.dna',bytes:4096},
    rigFace:{id:'b'.repeat(64),name:'face.dna',bytes:8192},
    rigShapes:{id:'c'.repeat(64),name:'expressions.ark.gz',bytes:1024}
  }
  const before=structuredClone(state)
  const files=await assemblyProjectFiles(state,()=>assert.fail('Fetched a generated rig attachment'))
  assert.deepEqual(Object.keys(files),['project.json'])
  const restored=await readProject(zipSync(files))
  assert.equal(restored.rig,undefined)
  assert.deepEqual(restored.attachments,{})
  assert.equal(restored.preset,state.preset)
  assert.deepEqual(restored.targets,state.targets)
  assert.equal(restored.head.preset,state.head.preset)
  assert.deepEqual(state,before)
  const saved=JSON.parse(strFromU8((await projectFiles(state))['project.json']))
  assert.deepEqual(saved.attachments,before.attachments)
  assert.deepEqual(saved.rig,before.rig)
})

test('an imported identity keeps its original project but cannot put source DNA into an assembly',async()=>{
  for(const slot of ['body','face']){
    const state=project('asian')
    state.attachments[slot]={id:'a'.repeat(64),name:'imported.bin'}
    assert.equal(assemblyIncludesProject(state),false)
    assert.deepEqual(await assemblyProjectFiles(state,()=>assert.fail('Fetched an identity source')),{})
    const saved=JSON.parse(strFromU8((await projectFiles(state))['project.json']))
    assert.deepEqual(saved.attachments,state.attachments)
    state.attachments[slot].format='creator-'+slot
    assert.equal(assemblyIncludesProject(state),true)
    assert.deepEqual(await assemblyProjectFiles(state,()=>Uint8Array.of(68,78,65,0,2,0,5)),{})
    const bytes=Uint8Array.of(4,5,6,7)
    const files=await assemblyProjectFiles(state,()=>bytes)
    assert.deepEqual(files['assets/'+state.attachments[slot].id],bytes)
  }
})
