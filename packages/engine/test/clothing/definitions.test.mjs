import test from 'node:test'
import assert from 'node:assert/strict'
import {addGarmentPreset,presetRegions} from '../../src/clothing/atelier.ts'
import {
  contactRegion,damageHold,damageRegions,supportsContact,supportsTool,surfaceFamily,templates,underLayer
} from '../../src/clothing/definitions.ts'
import {
  createGarment,editRegion,normalizeWardrobe,packWardrobe,resetRegion,setFabric,templates as wardrobeTemplates
} from '../../src/clothing/wardrobe.ts'

test('surface selection is independent of names, with custom cuts and couture retaining precedence',()=>{
  assert.equal(templates,wardrobeTemplates)
  const families={
    tailored:['sandTop','sandShorts','sweater','jacket'],fitted:['stocking','ribbon'],
    couture:['suntunic','sunveil'],loose:['skirt','shirt','dress','custom']
  }
  for(const [family,types] of Object.entries(families))for(const type of types){
    const item=createGarment(type,{name:'Renamed'})
    assert.equal(surfaceFamily(item),family,type)
    for(const tool of ['select','pull','pin'])assert.ok(supportsTool(item,tool),type)
    assert.equal(supportsTool(item,'slide'),type==='ribbon')
    assert.equal(supportsTool(item,'tear'),type==='stocking')
    assert.equal(supportsTool(item,'repair'),type==='stocking')
  }
  assert.equal(surfaceFamily({type:'sweater',pattern:{}}),'loose')
  assert.equal(surfaceFamily({type:'sunveil',pattern:{}}),'couture')
  assert.equal(supportsTool(null,'pull'),false)
  assert.equal(supportsTool({type:'constructor'},'pin'),false)
})

test('visible layers suppress only the corresponding legacy clothing',()=>{
  const look={clothing:true,stockings:60}
  const items=['jacket','sandShorts','stocking'].map(type=>createGarment(type))
  const hidden={...look,clothing:false}
  assert.equal(underLayer(hidden,items),hidden)
  assert.deepEqual(underLayer(look,items),{...look,meshTop:true,meshShorts:true,fittedStockings:true,stockings:0})
  items[2].visible=false
  assert.deepEqual(underLayer(look,items),{...look,meshTop:true,meshShorts:true,fittedStockings:false})
  assert.equal(underLayer(look,[items[2],createGarment('ribbon')]),look)
  assert.equal(look.stockings,60)
})

test('fit and cut determine contact and damage, independently of the local creation switch',()=>{
  const item=createGarment('stocking')
  assert.deepEqual(damageRegions(item),['whole','leg','heel','toe'])
  assert.ok(supportsContact(item,'band'))
  assert.equal(supportsContact(item,'whole'),false)
  item.regions.band.fit.highTop=true
  assert.equal(contactRegion(item),undefined)
  item.side='left'
  assert.equal(contactRegion(item),'band')
  assert.equal(contactRegion(createGarment('ribbon')),'band')
  assert.equal(contactRegion(createGarment('suntunic')),'belt')
  assert.equal(contactRegion(createGarment('dress')),'whole')
  assert.equal(contactRegion(createGarment('sweater')),undefined)
  editRegion(item,'leg','damage','enabled',false)
  for(const tool of ['pull','pin','repair'])assert.ok(supportsTool(item,tool,'leg'))
  assert.equal(supportsTool(item,'tear','band'),false)
  assert.equal(supportsTool(item,'repair','band'),false)
  assert.equal(supportsTool(item,'pull','missing'),false)
  assert.ok(supportsTool(item,'pin','band'))
})

test('whole knit controls apply only to eligible regions, retaining classic rate and protected band',()=>{
  const item=createGarment('stocking',{regions:{band:{damage:{enabled:true,hold:5}},toe:{damage:{rate:7}}}})
  const {band,leg,toe}=item.regions
  assert.equal(leg.damage.hold,damageHold.default)
  editRegion(item,'whole','damage','hold',3)
  for(const key of damageRegions(item))assert.equal(item.regions[key].damage.hold,3)
  editRegion(item,'band','damage','enabled',true)
  assert.equal(band.damage.enabled,false)
  assert.equal(band.damage.hold,undefined)
  editRegion(item,'leg','damage','hold',-1)
  editRegion(item,'toe','damage','hold',1000)
  assert.equal(leg.damage.hold,damageHold.min)
  assert.equal(toe.damage.hold,damageHold.max)
  assert.equal(toe.damage.rate,7)
  item.damageProfile='classic'
  const packed=packWardrobe({items:[item],selected:item.id})
  assert.equal(packed.version,2)
  assert.deepEqual(normalizeWardrobe(packed).items[0],item)
})

test('only newly added tights start staged, and reset preserves the optical response per region',()=>{
  const state={look:{}}
  const item=addGarmentPreset(state,'tights')
  assert.equal(item.damageProfile,'staged')
  for(const key of damageRegions(item))assert.equal(item.regions[key].material.knitVersion,2)
  assert.equal(item.regions.band.material.knitVersion,undefined)
  editRegion(item,'whole','material','thinningStretch',45)
  assert.equal(item.regions.heel.material.thinningStretch,45)
  setFabric(item,'leg','hosiery')
  assert.equal(item.regions.leg.material.knitVersion,2)
  const old=normalizeWardrobe({version:1,items:[{type:'stocking',id:'old',preset:'tights'}]})
  const legacy=old.items[0]
  resetRegion(legacy,'whole',presetRegions(legacy))
  assert.equal(legacy.damageProfile,undefined)
  assert.equal(legacy.regions.leg.material.knitVersion,undefined)
  assert.equal(packWardrobe(old).version,1)
  legacy.regions.heel.material={...item.regions.heel.material}
  resetRegion(legacy,'whole',presetRegions(legacy))
  assert.equal(legacy.regions.leg.material.knitVersion,undefined)
  assert.equal(legacy.regions.heel.material.knitVersion,2)
  assert.equal(legacy.regions.heel.material.thinningStretch,25)
  assert.equal(legacy.damageProfile,undefined)
  delete legacy.preset
  resetRegion(legacy,'whole')
  assert.equal(legacy.regions.heel.material.knitVersion,2)
  assert.equal(legacy.regions.leg.material.knitVersion,undefined)
})

test('unknown required settings fail before replacing or saving a design',()=>{
  const read=values=>normalizeWardrobe({version:2,items:[{id:'old',type:'stocking',...values}]})
  assert.throws(()=>read({damageProfile:'unknown'}),/profile/)
  assert.throws(()=>read({fitVersion:3}),/version/)
  assert.throws(()=>read({regions:{leg:{material:{knitVersion:3}}}}),/version/)
  assert.throws(()=>read({type:'ribbon',damageBake:{}}),/damage/)
  const item=createGarment('stocking')
  item.damageBake={version:3}
  assert.throws(()=>packWardrobe({items:[item]}),/damage/)
})

test('only opaque closed shoes hide extra toe geometry, even when reusing an appearance',()=>{
  for(const type of ['boots','buckles','strider','highTops','canvasLow']){
    const item=createGarment(type)
    const covered=underLayer({clothing:true},[item])
    assert.equal(covered.closedFootwear,true)
    assert.equal(underLayer(covered,[]).closedFootwear,undefined)
    item.regions.whole.material.opacity=.5
    assert.equal(underLayer(covered,[item]).closedFootwear,undefined)
    item.regions.whole.material.opacity=1
    item.visible=false
    assert.equal(underLayer(covered,[item]).closedFootwear,undefined)
  }
})
