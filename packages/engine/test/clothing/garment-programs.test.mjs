import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'
import test from 'node:test'
import {BackSide,PerspectiveCamera,Scene,ShaderLib} from 'three'

const hooks=registerHooks({load(url,ctx,next){
  if(url.endsWith('/epic/tables.js'))return {format:'module',shortCircuit:true,
    source:"export default {textiles:['Addons/textiles/fleece.png']}"}
  return next(url,ctx)
}})
const {createGarmentPrograms}=await import('../../src/clothing/garment-programs.js')
const {addGarmentPreset}=await import('../../src/clothing/atelier.js')
const {createGarmentMaterial}=await import('../../src/clothing/shader.js')
hooks.deregister()

function studio(){
  const calls=[],objects=new WeakMap()
  let target=null
  const stage={camera:new PerspectiveCamera(),scene:new Scene(),quality:{stats:{processing:true}}}
  const gl={flush(){},isContextLost:()=>false}
  stage.renderer={
    getRenderTarget:()=>target,setRenderTarget:v=>{target=v},getContext:()=>gl,
    extensions:{has:name=>name==='KHR_parallel_shader_compile'},
    shadowMap:{enabled:true},properties:objects,
    compile(mesh,camera,scene){
      assert.equal(camera,stage.camera)
      assert.equal(scene,stage.scene)
      assert.equal(mesh.parent,null)
      calls.push({target,materials:mesh.material.slice(),sides:mesh.material.map(m=>m.side),single:mesh.material.map(m=>m.forceSinglePass)})
      for(const m of mesh.material){
        const {programs}=objects.get(m)??{programs:new Map()}
        programs.set(m.side,{isReady:()=>true,getUniforms(){this.inspected=true}})
        objects.set(m,{programs})
      }
    }
  }
  return {stage,calls,programs:createGarmentPrograms(stage)}
}
const piece=name=>addGarmentPreset({look:{}},name)

test('library shaders warm without requesting images, fitting, drawing or retaining maps',async t=>{
  const {stage,calls,programs}=studio()
  const original=globalThis.Image
  let images=0
  globalThis.Image=class{constructor(){images++}}
  t.after(()=>{if(original)globalThis.Image=original;else delete globalThis.Image})
  const top=piece('hoodie')
  top.regions.body.material.colorMap='data:image/png;base64,AAAA'
  assert.equal(await programs.warm([top]),true)
  const body=calls[0].materials.find(m=>m.name==='body')
  assert.equal(body.defines.CLOTH_SWATCH,1)
  assert.equal(body.defines.CLOTH_MAP_colorMap,1)
  assert.equal(stage.renderer.properties.get(body).programs.get(body.side).inspected,true)
  assert.equal(images,0)
  assert.equal(calls[0].target.width,1)
  assert.equal(stage.renderer.getRenderTarget(),null)
  assert.equal(stage.scene.children.length,0)
  top.regions.body.material.color='#ffaadd'
  top.regions.body.material.colorMap='data:image/png;base64,BBBB'
  await programs.warm([top])
  assert.equal(calls.length,1)
  stage.quality.stats.processing=false
  await programs.warm([top])
  assert.equal(calls[1].target,null)
  programs.dispose()
})

test('the first stocking grip has both resting and lifted programs ready',async()=>{
  const {calls,programs}=studio()
  const outfit=[piece('tights'),piece('hoodie')]
  await programs.warmStockings(outfit)
  assert.equal(calls.length,2)
  const [rest,lift]=calls
  assert.ok(lift.materials.length)
  assert.ok(lift.single.every(v=>!v))
  for(const m of lift.materials){
    assert.ok(m.defines.CLOTH_KNIT)
    assert.equal(rest.single[rest.materials.indexOf(m)],true)
    assert.equal(m.forceSinglePass,true)
  }
  await programs.warmStockings(outfit)
  assert.equal(calls.length,2)
  programs.dispose()
})

test('layer contact and glass back faces match the rendering passes',async()=>{
  const {calls,programs}=studio()
  const skirt=piece('plaidMini'),shirt=piece('longTee')
  await programs.warm([skirt])
  assert.ok(calls[0].materials.every(m=>!m.defines.CLOTH_LAYER_CONTACT))
  shirt.visible=false
  await programs.warm([skirt,shirt])
  assert.equal(calls.length,1)
  await programs.warm([skirt,piece('hoodie')])
  assert.ok(calls[1].materials.some(m=>m.defines.CLOTH_LAYER_CONTACT))
  await programs.warm([piece('glasses')])
  assert.deepEqual(calls[3].sides,[BackSide,BackSide])
  programs.dispose()
})

test('adding frames in Studio also prepares the existing opaque pieces for transmission',async()=>{
  const {stage,calls,programs}=studio()
  stage.quality.stats.processing=false
  const outfit=[piece('hoodie'),piece('sandShorts')],frames=piece('glasses')
  await programs.warm(outfit)
  await programs.warm([...outfit,frames])
  const opaque=calls[2]
  assert.ok(opaque.target)
  assert.ok(opaque.materials.every(m=>!m.transparent&&!m.transmission))
  assert.ok(opaque.materials.some(m=>m.name==='body'))
  assert.ok(opaque.materials.some(m=>m.defines.CLOTH_INTERLOCK))
  assert.equal(stage.renderer.getRenderTarget(),null)
  await programs.warm([...outfit,frames])
  assert.equal(calls.length,4)
  programs.dispose()
})

test('the library links wool without rasterizing the two tiles on the main thread',async t=>{
  const {calls,programs}=studio()
  const original=globalThis.Worker
  let workers=0,stopped=0
  const wool=new Uint8Array(384*384*4),rib=new Uint8Array(576*576*4)
  globalThis.Worker=class{
    constructor(){
      workers++
      queueMicrotask(()=>this.onmessage({data:{wool,rib}}))
    }
    terminate(){stopped++}
  }
  t.after(()=>{if(original)globalThis.Worker=original;else delete globalThis.Worker})
  const yarn=m=>{
    const s={...ShaderLib.standard,uniforms:{}}
    m.onBeforeCompile(s)
    return [s.uniforms.g_woolLoops.value,s.uniforms.crewLoops.value]
  }
  await programs.warm([piece('knitCrew')])
  assert.deepEqual(yarn(calls[0].materials[0]),[null,null])
  await programs.warm([piece('beanie')])
  assert.equal(workers,1)
  assert.equal(stopped,1)
  const m=createGarmentMaterial({shader:'wool'},{type:'knitCrew',region:'body'})
  const [thread,loops]=yarn(m)
  assert.equal(thread.image.data,wool)
  assert.equal(loops.image.data,rib)
  m.dispose()
  programs.dispose()
})

test('closing a stage while links are pending releases every stub and stops polling',async()=>{
  const {stage,calls,programs}=studio()
  const {compile,properties}=stage.renderer
  let polls=0,released=0
  stage.renderer.compile=(...args)=>{
    compile(...args)
    for(const m of args[0].material){
      m.addEventListener('dispose',()=>released++)
      properties.get(m).programs.set('slow',{isReady(){polls++;return false}})
    }
  }
  const result=programs.warm([piece('hoodie')])
  programs.dispose()
  assert.equal(await result,false)
  assert.equal(polls,1)
  assert.equal(released,calls[0].materials.length)
  assert.equal(await programs.warm([piece('cargo')]),false)
})

test('the renderer releases old shader variants even while the library stays open',async()=>{
  const {calls,programs}=studio()
  const top=piece('hoodie')
  const slots=['opacityMap','normalMap','colorMap','roughnessMap','weaveNormalMap']
  let drops=0
  for(let mask=0;mask<=32;mask++){
    top.regions.body.material.twoSided=mask<32
    for(const [i,key] of slots.entries())top.regions.body.material[key]=mask&(1<<i)?'data:image/png;base64,AA==':''
    await programs.warm([top])
    if(!mask)for(const m of calls[0].materials)m.addEventListener('dispose',()=>drops++)
  }
  assert.equal(calls.length,33)
  assert.equal(drops,calls[0].materials.length)
  programs.dispose()
})
