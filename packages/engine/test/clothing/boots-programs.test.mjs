import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'
import test from 'node:test'
import {ShaderLib} from 'three'

// Model the installed leather swatch without loading or decoding an asset.
const tables=registerHooks({load(url,ctx,next){
  if(url.endsWith('/epic/tables.js'))return {format:'module',shortCircuit:true,
    source:"export default {textiles:['Addons/textiles/leather.png']}"}
  return next(url,ctx)
}})
const {addGarmentPreset}=await import('../../src/clothing/atelier.js')
const {createGarmentMaterial}=await import('../../src/clothing/shader.js')
tables.deregister()

const styles=['boots','buckles','strider']
function compile(item,region){
  const material=createGarmentMaterial(item.regions[region].material,{type:item.type,region,precompile:true})
  try{
    const shader={...ShaderLib.standard,uniforms:{}}
    material.onBeforeCompile(shader)
    return {...shader,key:material.customProgramCacheKey(),defines:material.defines}
  }finally{material.dispose()}
}

test('all three boot cuts share one finish per swatch variant and retain per-piece uniforms',()=>{
  const first=compile(addGarmentPreset({look:{}},'boots'),'upper')
  const pieces=new Map(),variants=new Map()
  const reflectance={whole:1,upper:.5,facing:.31,thread:.3,rubber:.29,cords:.77}
  for(const type of styles){
    const item=addGarmentPreset({look:{}},type)
    for(const [name,amount] of Object.entries(reflectance)){
      const {key,defines,vertexShader,fragmentShader,uniforms}=compile(item,name)
      const label=type+' '+name
      assert.equal(key,first.key,label)
      assert.ok(vertexShader===first.vertexShader&&fragmentShader===first.fragmentShader,label)
      const swatch=['whole','upper','facing'].includes(name)
      assert.equal(!!defines.CLOTH_SWATCH,swatch,label)
      if(variants.has(swatch))assert.deepEqual(defines,variants.get(swatch),label)
      else variants.set(swatch,defines)
      const id=uniforms.g_bootPiece.value
      assert.ok(Number.isInteger(id),label)
      if(pieces.has(name))assert.equal(id,pieces.get(name),label)
      pieces.set(name,id)
      assert.deepEqual(uniforms.g_bootReflection.value,[amount,amount*.35],label)
    }
  }
  assert.equal(new Set(pieces.values()).size,pieces.size)
})

test('leather keeps its direct reflection when optional fiber highlights are disabled',()=>{
  for(const type of styles){
    const item=addGarmentPreset({look:{}},type)
    for(const name of ['upper','facing']){
      const {defines,fragmentShader}=compile(item,name)
      // The separate hosiery path must leave the boot polish in direct light.
      assert.equal(defines.CLOTH_HOSIERY_SURFACE,0)
      assert.match(fragmentShader,/void clothDirect\([\s\S]*float lacquer=/,type+' '+name)
      assert.match(fragmentShader,/#define RE_Direct clothDirect/)
    }
  }
})

test('boot hardware keeps the separate metal shader',()=>{
  for(const type of styles){
    const item=addGarmentPreset({look:{}},type)
    const trim=compile(item,'hardware')
    assert.notEqual(trim.key,compile(item,'rubber').key)
    assert.equal(trim.defines.CLOTH_TRIM,1)
    assert.equal(trim.uniforms.g_bootPiece,undefined)
    assert.doesNotMatch(trim.fragmentShader,/g_bootPiece/)
  }
})
