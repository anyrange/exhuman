import test from 'node:test'
import assert from 'node:assert/strict'
import {strToU8} from 'fflate'
import {projectFiles} from '../../src/app/storage.ts'

test('small projects retain their formatting and compact output still obeys the byte limit',async()=>{
  const doc={preset:'neutral',look:{hair:'none'}}
  assert.deepEqual((await projectFiles(doc))['project.json'],strToU8(JSON.stringify(doc,null,2)))
  await assert.rejects(projectFiles({...doc,notes:'界'.repeat(700000)}),/local project budget/)
})
