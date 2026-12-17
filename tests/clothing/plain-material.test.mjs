import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'
import test from 'node:test'
import {nightPresets} from '../../src/content/night.js'

const hooks=registerHooks({load(url,ctx,next){
  if(url.endsWith('/epic/tables.js'))return {format:'module',shortCircuit:true,source:'export default {}'}
  return next(url,ctx)
}})
const {addGarmentPreset}=await import('../../src/clothing/atelier.js')
const {createGarmentMaterial,updateGarmentMaterial,garmentUniforms,shaderOptions}=await import('../../src/clothing/shader.js')
hooks.deregister()

test('only silk and sheer knit use the hosiery surface, regardless of garment and diagnostic',()=>{
  for(const [shader] of shaderOptions){
    for(const type of ['stocking','hoodie']){
      const options={type,region:type==='stocking'?'leg':'body',precompile:true}
      const m=createGarmentMaterial({shader},options)
      const expected=['silk','hosiery'].includes(shader)?1:0
      for(const diagnostic of ['strain','contact','damage','none']){
        updateGarmentMaterial(m,{shader},{...options,diagnostic})
        assert.equal(m.defines.CLOTH_HOSIERY_SURFACE,expected,type+'/'+shader)
        assert.equal(m.transparent,diagnostic==='none'&&(!!expected||shader==='lace'))
      }
      m.dispose()
    }
  }
})

test('an override can enable hosiery without changing opacity or splitting ordinary fabric programs',()=>{
  const options={type:'hoodie',region:'body'}
  const m=createGarmentMaterial({shader:'jersey',opacity:.7},options)
  const initial=m.version,defines={...m.defines}
  const set=shader=>updateGarmentMaterial(m,{shader,opacity:.7,roughness:.52},options)
  for(const shader of ['velvet','satin','denim','lace'])set(shader)
  assert.equal(m.version,initial)
  assert.equal(m.transparent,true)
  set('silk')
  assert.ok(m.version>initial)
  assert.equal(m.defines.CLOTH_HOSIERY_SURFACE,1)
  assert.equal(m.transparent,true)
  const silk=m.version
  updateGarmentMaterial(m,{shader:'silk',opacity:.7,detailNormalPower:.37},options)
  assert.equal(garmentUniforms(m).g_detailNormalPower.value,.37)
  assert.equal(m.version,silk)
  set('jersey')
  assert.ok(m.version>silk)
  assert.deepEqual(m.defines,defines)
  m.dispose()
})

test('switching to a mapped fabric reuses its warmed program key',()=>{
  const options={type:'stocking',region:'leg',precompile:true}
  const knit={shader:'hosiery',knitVersion:2,colorMap:'data:image/png;base64,AA=='}
  const warm=createGarmentMaterial(knit,options)
  const edited=createGarmentMaterial({shader:'woven'},options)
  updateGarmentMaterial(edited,knit,options)
  assert.deepEqual(Object.entries(edited.defines),Object.entries(warm.defines))
  warm.dispose()
  edited.dispose()
})

test('the new flag never splits previously shared After Hours preset programs',()=>{
  const flags=new Map()
  for(const {id} of nightPresets){
    const {type,regions}=addGarmentPreset({look:{}},id)
    for(const [region,{material}] of Object.entries(regions)){
      const m=createGarmentMaterial(material,{type,region,precompile:true})
      const {CLOTH_HOSIERY_SURFACE:flag,...defines}=m.defines
      const key=JSON.stringify([m.type,m.customProgramCacheKey(),defines,m.side,m.transparent,m.transmission])
      if(flags.has(key))assert.equal(flag,flags.get(key),type+'/'+region)
      flags.set(key,flag)
      m.dispose()
    }
  }
})
