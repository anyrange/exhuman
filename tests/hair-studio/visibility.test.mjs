import assert from 'node:assert/strict'
import test from 'node:test'
import {project,presetsFor} from '../../src/app/models.js'
import {nativeProject,normalizeProject,bundle,readProject} from '../../src/app/storage.js'
import {settings} from '../../src/hair-studio/curves.js'

test('new projects have no hairstyle unless their source supplies one',()=>{
  for(const id of presetsFor('epic'))assert.equal(project(id).look.hair,'none',id)
  for(const frame of [-1,1]){
    const entry={id:'ue:Example',name:'Example',values:{28:frame},prior:[],raw:[]}
    assert.equal(nativeProject(entry).look.hair,'none')
    assert.equal(nativeProject({...entry,look:{hair:'crop'}}).look.hair,'crop')
  }
  assert.equal(normalizeProject({preset:'asian'}).look.hair,'none')
})

test('legacy preset cuts are recoverable and customized cuts stay visible',()=>{
  for(const [id,hair] of [['asian','bun']]){
    const old=project(id)
    delete old.look.showHair
    old.look.hair=hair
    const loaded=normalizeProject(old)
    assert.equal(loaded.look.hair,hair)
    assert.equal(loaded.look.showHair,false)
    loaded.look.showHair=true
    assert.equal(normalizeProject(loaded).look.showHair,true)
    old.look.hair=hair==='bun'?'crop':'bun'
    assert.equal(normalizeProject(old).look.showHair,true)
    old.look.hair=hair
    old.look.hairColor='#654321'
    assert.equal(normalizeProject(old).look.showHair,true)
  }
})

test('hidden Studio styles survive a project round trip with edits intact',async()=>{
  const s=project('asian')
  Object.assign(s.look,{hair:'studio',showHair:false,groom:{...settings('bob'),length:123}})
  const restored=await readProject(await bundle(s))
  assert.deepEqual(restored.look.groom,s.look.groom)
  assert.equal(restored.look.hair,'studio')
  assert.equal(restored.look.showHair,false)
  delete s.look.showHair
  assert.equal(normalizeProject(s).look.showHair,true)
})
