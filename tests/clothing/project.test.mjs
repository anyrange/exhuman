import {test} from 'node:test'
import assert from 'node:assert/strict'
import {unzipSync,zipSync,strFromU8} from 'fflate'
import {bundle,readProject} from '../../src/app/storage.js'
import {restoreTab} from '../../src/app/reset.js'
import {project} from '../../src/app/models.js'
import {applyPetiteFit} from '../../src/survey/petite-fit.js'
import {addGarment,createWardrobe} from '../../src/clothing/wardrobe.js'

function outfit(){
  const s=applyPetiteFit(project('asian'))
  s.wardrobe=createWardrobe()
  addGarment(s.wardrobe,'stocking')
  const band=addGarment(s.wardrobe,'ribbon')
  band.regions.band.fit.height=66
  const skirt=addGarment(s.wardrobe,'skirt')
  skirt.regions.whole.fit.autoSize=false
  s.wardrobe.selected=band.id
  s.look.clothing=true
  return s
}

test('a fitted project preserves ordered garments, fit, patterns and selection across two archive cycles',async()=>{
  const state=outfit(),zip=await bundle(state)
  const files=unzipSync(zip)
  const main=JSON.parse(strFromU8(files['project.json']))
  assert(!main.wardrobe)
  assert.match(main.wardrobeHash,/^[a-f0-9]{64}$/)
  const loaded=await readProject(zip)
  assert.equal(loaded.pose,'asianFitted')
  assert.deepEqual(loaded.wardrobe.items.map(i=>i.type),['skirt','ribbon','stocking'])
  assert.equal(loaded.wardrobe.items[0].regions.whole.fit.autoSize,false)
  assert.equal(loaded.wardrobe.items[1].regions.band.fit.height,66)
  assert.equal(loaded.wardrobe.selected,state.wardrobe.selected)
  assert.deepEqual((await readProject(await bundle(loaded))).wardrobe,loaded.wardrobe)
})

test('missing or altered wardrobe entries fail integrity checks',async()=>{
  const files=unzipSync(await bundle(outfit()))
  files['wardrobe.json'][3]^=1
  await assert.rejects(readProject(zipSync(files)),/wardrobe is incomplete/)
  delete files['wardrobe.json']
  await assert.rejects(readProject(zipSync(files)),/wardrobe is incomplete/)
})

test('legacy projects keep their base clothing and Clothing reset leaves skin and pose edits alone',async()=>{
  const base=applyPetiteFit(project('asian'))
  base.look.stockings=47
  const archive=await bundle(base)
  assert(!unzipSync(archive)['wardrobe.json'])
  const loaded=await readProject(archive)
  const s=outfit()
  s.look.skin='#d2aa92'
  s.angles.example=2
  restoreTab(s,loaded,'Clothing')
  assert(!s.wardrobe)
  assert.equal(s.look.stockings,47)
  assert.equal(s.look.skin,'#d2aa92')
  assert.equal(s.angles.example,2)
  const saved=outfit()
  restoreTab(s,saved,'Clothing')
  s.wardrobe.items[1].regions.band.fit.height=12
  assert.equal(saved.wardrobe.items[1].regions.band.fit.height,66)
})

test('Style reset preserves the wardrobe, base outfit and imported clothing',()=>{
  const base=project('asian'),s=outfit()
  s.look.skin='#d2aa92'
  s.look.outer='custom'
  s.look.stockings=23
  s.attachments.outer={name:'jacket.glb'}
  const wardrobe=structuredClone(s.wardrobe)
  restoreTab(s,base,'Style','Skin')
  assert.equal(s.look.skin,base.look.skin)
  assert.deepEqual(s.wardrobe,wardrobe)
  assert.equal(s.look.clothing,true)
  assert.equal(s.look.stockings,23)
  assert.equal(s.look.outer,'custom')
  assert.equal(s.attachments.outer.name,'jacket.glb')
  restoreTab(s,base,'Clothing')
  assert.equal(s.look.outer,base.look.outer)
  assert.equal(s.attachments.outer,undefined)
})
