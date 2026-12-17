import test from 'node:test'
import assert from 'node:assert/strict'
import {strToU8} from 'fflate'
import {project} from '../../src/app/models.js'
import {bundle,projectFiles,readProject} from '../../src/app/storage.js'
import {guides,N,settings} from '../../src/hair-studio/curves.js'
import {commitShape} from '../../src/hair-studio/shape-stroke.js'

test('a project with dense sculpt passes survives a portable save without dropping edits',async()=>{
  const state=project('neutral'),groom=settings('waves')
  Object.assign(state.look,{hair:'studio',groom})
  // Smoothing between strokes keeps each through-layer displacement table.
  for(let i=0;i<4;i++){
    if(i)groom.edits.push({op:'Smooth',t:.6,delta:[0,0,0],hits:[[0,.5]]})
    const hits=Array.from({length:guides},(_,id)=>[id,[1,...Array(3*(N-1)).fill(i+1)]])
    commitShape(groom,{op:'Shape',hits})
  }
  assert.ok(strToU8(JSON.stringify(state,null,2)).length>2e6)
  assert.ok(strToU8(JSON.stringify(state)).length<2e6)
  const reopened=await readProject(await bundle(state))
  assert.deepEqual(reopened.look.groom,groom)
})

test('small projects retain their formatting and compact output still obeys the byte limit',async()=>{
  const doc={preset:'neutral',look:{hair:'none'}}
  assert.deepEqual((await projectFiles(doc))['project.json'],strToU8(JSON.stringify(doc,null,2)))
  await assert.rejects(projectFiles({...doc,notes:'界'.repeat(700000)}),/local project budget/)
})
