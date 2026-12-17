import test from 'node:test'
import assert from 'node:assert/strict'
import {Mesh,PlaneGeometry} from 'three'
import {createGarment,editRegion} from '../../src/clothing/wardrobe.js'
import {applySheerKnit,canUpgradeSheerKnit,upgradeSheerKnit} from '../../src/clothing/stocking-material.js'
import {
  normalizeMaterial,materialControls,knitCoverage,createGarmentMaterial,
  updateGarmentMaterial,garmentUniforms,syncKnitShadow,disposeKnitShadow
} from '../../src/clothing/shader.js'

test('legacy and revised knit keep distinct units and never infer an upgrade',()=>{
  const fields=v=>materialControls('hosiery',v).flatMap(g=>g.fields)
  const old={shader:'hosiery',frostClearAtStretch:.27}
  const revised=normalizeMaterial({...old,knitVersion:2})
  assert.equal(revised.thinningStretch,25)
  assert.equal(revised.frostClearAtStretch,.27)
  const control=fields(2).find(f=>f.key==='thinningStretch')
  assert.equal(control.label,'Stretch for thinning')
  assert.equal(control.unit,'%')
  assert.ok(!fields(2).some(f=>f.key==='frostClearAtStretch'))
  for(const knitVersion of [1,undefined]){
    assert.ok(fields(knitVersion).some(f=>f.key==='frostClearAtStretch'))
    assert.ok(!fields(knitVersion).some(f=>f.key==='thinningStretch'))
    const loaded=normalizeMaterial({...old,knitVersion},revised)
    assert.equal(loaded.knitVersion,knitVersion)
    assert.ok(!('thinningStretch' in loaded))
  }
  for(const knitVersion of [0,3,'2',null])assert.throws(()=>normalizeMaterial({...old,knitVersion}),/knit version/)
  for(const [input,expected] of [[0,2],[500,200],[NaN,25]]){
    assert.equal(normalizeMaterial({...revised,thinningStretch:input}).thinningStretch,expected)
  }
})

test('explicit upgrade preserves existing edits, mixed versions and replacement materials',()=>{
  const item=applySheerKnit(createGarment('stocking'),key=>key==='toe'?2:1)
  const {leg,heel,toe,band}=item.regions
  Object.assign(leg.material,{color:'#8899ff',frostClearAtStretch:.4,opacityMap:'data:image/png;base64,AA=='})
  heel.material=normalizeMaterial({shader:'silk'})
  toe.material.thinningStretch=49
  band.material=normalizeMaterial({shader:'hosiery'})
  const before=structuredClone(item)
  assert.ok(canUpgradeSheerKnit(item))
  assert.equal(upgradeSheerKnit(item),item)
  assert.ok(!canUpgradeSheerKnit(item))
  for(const key of ['whole','leg'])Object.assign(before.regions[key].material,{knitVersion:2,thinningStretch:25})
  assert.deepEqual(item,before)
  assert.deepEqual(upgradeSheerKnit(item),before)
  editRegion(item,'whole','material','thinningStretch',37)
  assert.equal(leg.material.thinningStretch,37)
  assert.equal(toe.material.thinningStretch,37)
  for(const region of [heel,band])assert.ok(!('thinningStretch' in region.material))
})

test('portable coverage has independent extension, compression and foot responses',()=>{
  const base=.8,at=(stretch,foot=0)=>knitCoverage(base,foot,stretch,.25,0)
  assert.equal(knitCoverage(base,0,25,0,0),base)
  assert.equal(knitCoverage(0,1,25,0,.9),0)
  assert.ok(at(5)<at(25)&&at(25)<at(100)&&at(100)<base)
  assert.ok(at(25,1)>at(25))
  assert.ok(knitCoverage(base,0,25,.25,.1)>at(25))
  assert.equal(knitCoverage(1,0,25,0,.3),1)
})

test('material swaps rebind optics and only lifted revised regions draw a shadow',()=>{
  const settings={shader:'hosiery'},options={type:'stocking',region:'leg'}
  const m=createGarmentMaterial(settings,options),u=garmentUniforms(m)
  const cuff=createGarmentMaterial({shader:'rib'},{type:'stocking',region:'band'})
  const mesh=new Mesh(new PlaneGeometry(),[m,cuff]),before=mesh.onBeforeShadow
  syncKnitShadow(mesh,true)
  assert.equal(mesh.castShadow,false)
  assert.equal(mesh.customDepthMaterial,undefined)
  settings.knitVersion=2
  updateGarmentMaterial(m,settings,options)
  const version=m.version
  assert.equal(u.g_knitVersion.value,2)
  assert.ok(m.forceSinglePass)
  settings.thinningStretch=42
  updateGarmentMaterial(m,settings,options)
  assert.equal(m.version,version)
  assert.equal(u.g_thinningStretch.value,42)
  const surface=mesh.geometry
  syncKnitShadow(mesh,true)
  assert.ok(mesh.castShadow&&!m.forceSinglePass)
  const lifted=mesh.geometry
  assert.notEqual(lifted,surface)
  for(const key of ['attributes','index','groups','drawRange','boundingBox','boundingSphere']){
    assert.equal(lifted[key],surface[key])
  }
  const depth=mesh.customDepthMaterial,distance=mesh.customDistanceMaterial
  const density=index=>{
    mesh.onBeforeShadow(null,mesh,null,null,mesh.geometry,depth,{materialIndex:index})
    return depth.uniforms.knitDensity.value.x
  }
  assert.equal(density(0),m.opacity)
  assert.equal(density(1),0)
  syncKnitShadow(mesh,false)
  assert.equal(mesh.geometry,surface)
  assert.equal(density(0),0)
  assert.ok(!mesh.castShadow&&m.forceSinglePass)
  syncKnitShadow(mesh,true)
  assert.equal(mesh.geometry,lifted)
  assert.equal(mesh.customDepthMaterial,depth)
  updateGarmentMaterial(m,{shader:'hosiery'},options)
  syncKnitShadow(mesh,true)
  assert.equal(u.g_knitVersion.value,1)
  assert.equal(u.g_thinningStretch.value,25)
  assert.ok(!mesh.castShadow&&!m.forceSinglePass)
  let released=0
  for(const caster of [depth,distance,lifted])caster.addEventListener('dispose',()=>released++)
  disposeKnitShadow(mesh)
  disposeKnitShadow(mesh)
  assert.equal(released,3)
  assert.equal(mesh.geometry,surface)
  assert.ok(surface.attributes.position&&surface.index)
  assert.equal(mesh.onBeforeShadow,before)
  mesh.geometry.dispose()
  m.dispose()
  cuff.dispose()
})
