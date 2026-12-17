import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'
import test from 'node:test'
import {ShaderLib} from 'three'

// Exercise the editor's swatch defines without reading any installed pack.
const hooks=registerHooks({load(url,context,next){
  if(url.endsWith('/epic/tables.js'))return {format:'module',shortCircuit:true,
    source:"export default {textiles:['Addons/textiles/canvas.png','Addons/textiles/woven.png']}"}
  return next(url,context)
}})
const {addGarmentPreset}=await import('../../src/clothing/atelier.js')
const {createGarmentMaterial}=await import('../../src/clothing/shader.js')
hooks.deregister()

test('high-tops share a program per fabric configuration and keep independent finishes',()=>{
  const {regions}=addGarmentPreset({look:{}},'highTops')
  const programs=new Map(),pieces={}
  for(const [region,{material:settings}] of Object.entries(regions)){
    const material=createGarmentMaterial(settings,{type:'highTops',region,precompile:true})
    try{
      const shader={...ShaderLib.standard,uniforms:{}}
      material.onBeforeCompile(shader)
      const defines=JSON.stringify(material.defines)
      const program={key:material.customProgramCacheKey(),vertex:shader.vertexShader,fragment:shader.fragmentShader}
      if(programs.has(defines))assert.deepEqual(program,programs.get(defines),region)
      else programs.set(defines,program)
      if(region==='eyelets'){
        assert.equal(material.defines.CLOTH_TRIM,1)
        assert.equal(shader.uniforms.g_highTopPiece,undefined)
      }else{
        pieces[region]=shader.uniforms.g_highTopPiece
        assert.ok(Number.isInteger(pieces[region]?.value),region)
      }
    }finally{material.dispose()}
  }
  assert.equal(programs.size,4) // plain, canvas, bundled yarn and metal
  const finishes=['sole','cap','stripe','bumper','stitches','canvas','laces']
  assert.equal(new Set(finishes.map(name=>pieces[name].value)).size,finishes.length)
  assert.equal(pieces.canvas.value,pieces.tongue.value)
  assert.equal(pieces.canvas.value,pieces.piping.value)
  assert.notEqual(pieces.canvas,pieces.tongue)
  assert.equal(pieces.whole.value,pieces.stitches.value)
})
