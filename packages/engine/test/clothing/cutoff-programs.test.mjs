import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'
import test from 'node:test'
import {ShaderLib} from 'three'

// Exercise the bundled swatch path without relying on installed textiles.
const tables=registerHooks({load(url,ctx,next){
  if(url.endsWith('/epic/tables.js'))return {format:'module',shortCircuit:true,
    source:"export default {textiles:['Addons/textiles/denim.png','Addons/textiles/woven.png']}"}
  return next(url,ctx)
}})
const {addGarmentPreset}=await import('../../src/clothing/atelier.js')
const {createGarmentMaterial}=await import('../../src/clothing/shader.js')
tables.deregister()

function compile(item,region,precompile){
  const material=createGarmentMaterial(item.regions[region].material,{type:'cutoff',region,precompile})
  try{
    const shader={...ShaderLib.standard,uniforms:{}}
    material.onBeforeCompile(shader)
    return {...shader,key:material.customProgramCacheKey(),defines:material.defines}
  }finally{material.dispose()}
}

test('cutoff warmup and wear share a textile program with independent regional finishes',()=>{
  const item=addGarmentPreset({look:{}},'cutoff')
  const regions=['whole','pockets','waistband','legs','seams','stitch','fringe']
  const program=compile(item,'legs',true)
  assert.equal(program.defines.CLOTH_SWATCH,1)
  assert.equal(program.defines.CLOTH_BUNDLES,1)
  assert.match(program.fragmentShader,/uniform int g_cutoffPiece;/)
  for(const precompile of [true,false]){
    const pieces=regions.map(region=>{
      const result=compile(item,region,precompile)
      assert.equal(result.key,program.key,region)
      assert.deepEqual(result.defines,program.defines,region)
      assert.ok(result.vertexShader===program.vertexShader&&result.fragmentShader===program.fragmentShader,region)
      const piece=result.uniforms.g_cutoffPiece
      assert.ok(Number.isInteger(piece.value),region)
      return piece
    })
    assert.equal(new Set(pieces).size,regions.length)
    const [trim,pocket,band,...distinct]=pieces.map(u=>u.value)
    assert.equal(trim,pocket)
    assert.equal(trim,band)
    assert.equal(new Set([trim,...distinct]).size,5)
  }
  const snaps=compile(item,'snaps',false)
  assert.notEqual(snaps.key,program.key)
  assert.equal(snaps.defines.CLOTH_TRIM,1)
  assert.equal(snaps.uniforms.g_cutoffPiece,undefined)
})
