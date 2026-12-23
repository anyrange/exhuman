import test from 'node:test'
import assert from 'node:assert/strict'
import {strToU8} from 'fflate'
import {emptyPlanes,packPhoto} from '../../src/skin/photo-map.ts'
import {projectFiles} from '../../src/app/storage.ts'

test('small projects retain their formatting and compact output still obeys the byte limit',async()=>{
  const doc={preset:'neutral',look:{hair:'none'}}
  assert.deepEqual((await projectFiles(doc))['project.json'],strToU8(JSON.stringify(doc,null,2)))
  await assert.rejects(projectFiles({...doc,notes:'界'.repeat(700000)}),/local project budget/)
})

test('the map of a photo skin does not count against the budget, but nothing else hides behind it',async()=>{
  const map=packPhoto(emptyPlanes()),photoSkin={version:1,map,strength:100,from:[]}
  const doc={preset:'neutral',look:{hair:'none',photoSkin}}
  const room=2_000_000-JSON.stringify({...doc,look:{hair:'none'}}).length-200
  await projectFiles({...doc,notes:'a'.repeat(room)})
  await assert.rejects(projectFiles({...doc,notes:'a'.repeat(room+map.length+2000)}),/local project budget/)
})
