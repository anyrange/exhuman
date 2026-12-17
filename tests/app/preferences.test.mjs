import {test} from 'node:test'
import assert from 'node:assert/strict'
import {preference,savePreferences} from '../../src/app/preferences.js'

function storage(t){
  const descriptor=Object.getOwnPropertyDescriptor(globalThis,'localStorage')
  const data=new Map([['forma.ui.units','"in"'],['forma.ui.ruler','false']])
  const api={
    getItem:key=>data.get(key)??null,
    setItem(key,value){
      if(key==='forma.ui.textureSize')throw Error('Storage full')
      data.set(key,value)
    },
    removeItem:key=>data.delete(key)
  }
  Object.defineProperty(globalThis,'localStorage',{value:api,configurable:true})
  t.after(()=>{
    if(descriptor)Object.defineProperty(globalThis,'localStorage',descriptor)
    else delete globalThis.localStorage
  })
  return data
}

test('preferences read existing browser keys and reject malformed values',t=>{
  const data=storage(t)
  assert.equal(preference('units'),'in')
  assert.equal(preference('ruler'),false)
  data.set('forma.ui.units','"unknown"')
  data.set('forma.ui.ruler','"false"')
  data.set('forma.ui.showEnds','{')
  data.set('forma.ui.captureSize','1234567')
  assert.equal(preference('units'),'cm')
  assert.equal(preference('ruler'),true)
  assert.equal(preference('showEnds'),false)
  assert.equal(preference('captureSize'),0)
})

test('failed browser and integration saves restore earlier preferences',async t=>{
  const data=storage(t),original=new Map(data)
  await assert.rejects(savePreferences({units:'mm',allBones:true,textureSize:512},()=>assert.fail()),/Storage full/)
  assert.deepEqual(data,original)
  await assert.rejects(savePreferences({units:'mm',allBones:true},async()=>{throw Error('Offline')}),/Offline/)
  assert.deepEqual(data,original)
  await savePreferences({allBones:true,units:'mm'})
  assert.equal(preference('allBones'),true)
  assert.equal(preference('units'),'mm')
  assert.equal(preference('ruler'),false)
})
