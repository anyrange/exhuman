import test from 'node:test'
import assert from 'node:assert/strict'
import {ShaderLib} from 'three'
import {addGarmentPreset} from '../../src/clothing/atelier.js'
import {createGarmentMaterial} from '../../src/clothing/shader.js'

test('cargo textiles share one program while keeping distinct wear patterns',()=>{
  const item=addGarmentPreset({look:{}},'cargo')
  const regions=['whole','pockets','seams','stitches','waistband']
  const pieces=new Set()
  let first
  for(const region of regions){
    const material=createGarmentMaterial(item.regions[region].material,{type:'cargo',region})
    try{
      const shader={...ShaderLib.standard,uniforms:{}}
      material.onBeforeCompile(shader)
      const {vertexShader,fragmentShader,uniforms}=shader
      const program={key:material.customProgramCacheKey(),defines:material.defines,vertexShader,fragmentShader}
      first??=program
      assert.deepEqual(program,first,region)
      const piece=uniforms.g_cargoPiece.value
      assert.ok(Number.isInteger(piece),region)
      pieces.add(piece)
    }finally{material.dispose()}
  }
  assert.equal(pieces.size,regions.length)
})
