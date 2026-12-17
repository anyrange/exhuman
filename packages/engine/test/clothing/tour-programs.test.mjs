import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'
import test from 'node:test'
import {ShaderLib,SRGBColorSpace} from 'three'

// Exercise both swatched jersey and the unswatched collar without any assets.
const tables=registerHooks({load(url,ctx,next){
  if(url.endsWith('/epic/tables.js'))return {format:'module',shortCircuit:true,
    source:"export default {textiles:['Addons/textiles/jersey.png']}"}
  return next(url,ctx)
}})
const {addGarmentPreset}=await import('../../src/clothing/atelier.js')
const {createGarmentMaterial}=await import('../../src/clothing/shader.js')
tables.deregister()

const item=addGarmentPreset({look:{}},'tourTee')
function compile(region,precompile,inspect){
  const material=createGarmentMaterial(item.regions[region].material,{type:item.type,region,precompile})
  try{
    const shader={...ShaderLib.standard,uniforms:{}}
    material.onBeforeCompile(shader)
    inspect?.(shader.uniforms)
    return {...shader,key:material.customProgramCacheKey(),defines:material.defines}
  }finally{material.dispose()}
}

test('Tour panels share one program per fabric variant and keep independent region uniforms',()=>{
  const first=compile('whole',true)
  const pieces=new Set()
  for(const region of Object.keys(item.regions)){
    const {key,defines,vertexShader,fragmentShader,uniforms}=compile(region,true)
    assert.equal(key,first.key,region)
    assert.ok(vertexShader===first.vertexShader&&fragmentShader===first.fragmentShader,region)
    if(region==='collar')assert.equal(defines.CLOTH_SWATCH,undefined)
    else assert.deepEqual(defines,first.defines,region)
    assert.equal(uniforms.tourPrint.value,null)
    assert.equal(uniforms.g_tourPrintSet.value,false)
    assert.ok(Number.isInteger(uniforms.g_tourPiece.value))
    pieces.add(uniforms.g_tourPiece.value)
  }
  assert.equal(first.defines.CLOTH_SWATCH,1)
  assert.equal(pieces.size,Object.keys(item.regions).length)
})

test('only live fronts bind ink, reusing the plate but disposing each texture independently',t=>{
  const {OffscreenCanvas,Path2D}=globalThis
  t.after(()=>{
    if(OffscreenCanvas)globalThis.OffscreenCanvas=OffscreenCanvas
    else delete globalThis.OffscreenCanvas
    if(Path2D)globalThis.Path2D=Path2D
    else delete globalThis.Path2D
  })
  let plates=0,disposed=0
  globalThis.Path2D=class{}
  globalThis.OffscreenCanvas=class{
    constructor(){plates++}
    getContext(){
      return {
        beginPath(){},ellipse(){},fill(){},stroke(){},fillRect(){},
        rotate(){},translate(){},scale(){},save(){},restore(){},
        createLinearGradient(){return {addColorStop(){}}}
      }
    }
  }
  const warm=compile('front',true)
  assert.equal(warm.uniforms.tourPrint.value,null)
  assert.equal(warm.uniforms.g_tourPrintSet.value,false)
  assert.equal(plates,1,'warm-up prepares the shared artwork')
  const inks=[]
  for(const region of ['front','back','sleeves','trim','collar','front']){
    const live=compile(region,false,({tourPrint,g_tourPrintSet})=>{
      assert.equal(g_tourPrintSet.value,region==='front')
      if(region!=='front')return assert.equal(tourPrint.value,null)
      const ink=tourPrint.value
      assert.equal(ink.colorSpace,SRGBColorSpace)
      assert.equal(ink.anisotropy,4)
      ink.addEventListener('dispose',()=>disposed++)
      inks.push(ink)
    })
    assert.equal(live.key,warm.key)
    assert.ok(live.fragmentShader===warm.fragmentShader)
  }
  assert.equal(plates,1)
  assert.notEqual(inks[0],inks[1])
  assert.equal(inks[0].image,inks[1].image)
  assert.equal(disposed,2)
})
