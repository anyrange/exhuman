import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'
import test from 'node:test'
import {ShaderLib} from 'three'

const hooks=registerHooks({load(url,ctx,next){
  if(url.endsWith('/epic/tables.js'))return {format:'module',shortCircuit:true,
    source:'export default {textiles:[]}'}
  return next(url,ctx)
}})
const {addGarmentPreset}=await import('../../src/clothing/atelier.js')
const {createGarmentMaterial,updateGarmentMaterial}=await import('../../src/clothing/shader.js')
hooks.deregister()

const {regions}=addGarmentPreset({look:{}},'hoodie')
function program(t,region,precompile=false){
  const m=createGarmentMaterial(regions[region].material,{type:'hoodie',region,precompile})
  t.after(()=>m.dispose())
  const shader={...ShaderLib.standard,uniforms:{}}
  m.onBeforeCompile(shader)
  return {m,...shader}
}

test('hoodie fabrics share the same source and program key, with independent finishes',t=>{
  const base=program(t,'sleeves',true)
  const finishes=new Map()
  for(const region of Object.keys(regions)){
    const {m,uniforms,vertexShader,fragmentShader}=program(t,region)
    if(region==='hardware'){
      assert.equal(m.defines.CLOTH_TRIM,1)
      assert.equal(uniforms.g_hoodiePiece,undefined)
      assert.doesNotMatch(fragmentShader,/hoodieNoise/)
      continue
    }
    assert.equal(m.customProgramCacheKey(),base.m.customProgramCacheKey(),region)
    assert.deepEqual(m.defines,base.m.defines,region)
    assert.equal(vertexShader,base.vertexShader,region)
    assert.equal(fragmentShader,base.fragmentShader,region)
    assert.ok(Number.isInteger(uniforms.g_hoodiePiece.value))
    finishes.set(region,uniforms.g_hoodiePiece.value)
  }
  assert.match(base.fragmentShader,/uniform int g_hoodiePiece;/)
  assert.equal(finishes.get('hood'),finishes.get('sleeves'))
  const different=['sleeves','body','pocket','stitching','cord','ribbing']
  assert.equal(new Set(different.map(key=>finishes.get(key))).size,different.length)
})

test('editing a hoodie piece keeps its finish and isolates texture slot changes',t=>{
  const pouch=program(t,'pocket',true),chest=program(t,'body',true)
  const finish=pouch.uniforms.g_hoodiePiece.value
  const jersey=chest.uniforms.g_kind.value
  const edit={...regions.pocket.material,shader:'woven'}
  updateGarmentMaterial(pouch.m,edit)
  assert.notEqual(pouch.uniforms.g_kind.value,jersey)
  assert.equal(chest.uniforms.g_kind.value,jersey)
  assert.deepEqual(pouch.m.defines,chest.m.defines)
  updateGarmentMaterial(pouch.m,{...edit,colorMap:'data:image/png;base64,AA=='})
  assert.equal(pouch.m.defines.CLOTH_MAP_colorMap,1)
  assert.equal(chest.m.defines.CLOTH_MAP_colorMap,undefined)
  const recompiled={...ShaderLib.standard,uniforms:{}}
  pouch.m.onBeforeCompile(recompiled)
  assert.equal(recompiled.uniforms.g_hoodiePiece.value,finish)
  assert.equal(recompiled.fragmentShader,chest.fragmentShader)
})
