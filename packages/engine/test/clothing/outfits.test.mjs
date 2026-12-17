import {test} from 'node:test'
import assert from 'node:assert/strict'
import {changeTop,wearOutfit} from '../../src/clothing/outfits.js'
import {addGarmentPreset,garmentPresets,presetRegions} from '../../src/clothing/atelier.js'
import {addGarment,createWardrobe,normalizeWardrobe,packWardrobe,resetRegion,selectedGarment} from '../../src/clothing/wardrobe.js'

// Older saved looks can still include a hidden alternative top.
function studioOutfit(top){
  const state={look:{},wardrobe:createWardrobe()}
  addGarmentPreset(state,'tights')
  addGarmentPreset(state,'pleats')
  const sweater=addGarment(state.wardrobe,'sweater')
  const jacket=addGarment(state.wardrobe,'jacket')
  changeTop(state.wardrobe,top==='sweater'?sweater.id:jacket.id)
  return packWardrobe(state.wardrobe)
}

test('the four fitted designs retain their settings and layering in either insertion order',()=>{
  const designs=garmentPresets.filter(p=>['sweater','pleats','tights','garter'].includes(p.id))
  assert.deepEqual(designs.map(p=>p.name).sort(),['Foldover sweater','Knife-pleated skirt','Satin garter','Sheer tights'])
  for(const order of [designs,designs.toReversed()]){
    const s={look:{clothing:false,stockings:45,skirt:true}}
    for(const {id} of order){
      const added=addGarmentPreset(s,id)
      assert.equal(selectedGarment(s.wardrobe),added)
      assert.equal(added.drape,undefined)
    }
    assert.deepEqual(s.look,{shade:'studio',clothing:true,stockings:0,skirt:false})
    const {items}=s.wardrobe
    assert.deepEqual(items.map(i=>i.type),['ribbon','sweater','skirt','stocking'])
    const [tie,sweater,skirt,tights]=items
    assert.equal(tie.side,'left')
    assert.equal(tie.regions.band.fit.height,100)
    assert.equal(tie.regions.band.contact.depth,1.5)
    assert.equal(tie.regions.bow.material.color,'#b1b2b0')
    assert.equal(tie.regions.bow.material.shader,'woven')
    assert.equal(sweater.regions.neckline.fit.tilt,12)
    assert.equal(skirt.pattern.block,'knife')
    assert.equal(skirt.regions.whole.material.color,'#6d8356')
    assert.equal(skirt.regions.front.material.weaveTiling,14.5)
    assert.equal(tights.regions.leg.material.opacity,.81)
    assert.equal(tights.regions.band.fit.highTop,true)
    const reopened=normalizeWardrobe(packWardrobe(s.wardrobe))
    // Recent outfits hash the serialized design. Reopening must retain the key order.
    assert.equal(JSON.stringify(reopened),JSON.stringify(s.wardrobe))
    for(const copy of reopened.items){
      const expected=structuredClone(copy.regions)
      copy.name='Renamed'
      copy.regions.whole.material.color='#ffffff'
      resetRegion(copy,'whole',presetRegions(copy))
      assert.deepEqual(copy.regions,expected)
    }
    skirt.regions.front.material.color='#ffffff'
    const another=addGarmentPreset(s,'pleats')
    assert.notEqual(another.id,skirt.id)
    assert.equal(another.regions.front.material.color,'#6d8356')
    assert.deepEqual(items.filter(i=>i!==another),[tie,sweater,skirt,tights])
  }
})

test('applying either outfit replaces clothing and preserves character data',()=>{
  for(const type of ['jacket','sweater']){
    const outfit=studioOutfit(type)
    const state={name:'Outfit check',pose:'asianFitted',look:{hair:'studio',outer:'warmup',bottom:'trousers',stockings:48,clothing:false},attachments:{groom:{id:'source'}},wardrobe:{items:[{type:'old'}]}}
    wearOutfit(state,outfit)
    assert.deepEqual(state.wardrobe.items.filter(i=>i.visible).map(i=>i.type),[type,'skirt','stocking'])
    assert.equal(selectedGarment(state.wardrobe).type,type)
    assert.equal(state.look.hair,'studio')
    assert.equal(state.attachments.groom.id,'source')
    assert.equal(state.pose,'asianFitted')
    assert.equal(state.look.clothing,true)
    assert.equal(state.look.stockings,0)
    assert.equal(state.look.outer,'none')
    assert.equal(state.look.bottom,'none')
    assert.equal(state.wardrobe.items.length,4)
  }
})

test('quick top switch keeps both pieces, fit edits, custom dye and shared layers',()=>{
  const state={look:{}},outfit=studioOutfit('jacket')
  wearOutfit(state,outfit)
  const w=state.wardrobe,[jacket,sweater,skirt,tights]=w.items
  jacket.regions.sleeves.fit.ease=9
  sweater.regions.whole.material.color='#315274'
  const shared=structuredClone([skirt,tights])
  changeTop(w,sweater.id)
  assert.equal(selectedGarment(w),sweater)
  assert.equal(jacket.visible,false)
  changeTop(w,jacket.id)
  assert.equal(selectedGarment(w),jacket)
  assert.equal(sweater.visible,false)
  assert.equal(jacket.regions.sleeves.fit.ease,9)
  assert.equal(sweater.regions.whole.material.color,'#315274')
  assert.deepEqual(w.items.slice(2),shared)
  assert.notEqual(outfit.items[0].regions.sleeves.fit.ease,9)
})
