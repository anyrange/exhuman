import test from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'

// Exercise the editor path with a synthetic catalog and no local package.
const hooks=registerHooks({load(url,ctx,next){
  if(url.endsWith('/epic/tables.js'))return {format:'module',shortCircuit:true,
    source:"export default {textiles:['Addons/textiles/fleece.png']}"}
  return next(url,ctx)
}})
const {createGarmentMaterial,updateGarmentMaterial,garmentUniforms}=await import('../../src/clothing/shader.js')
hooks.deregister()

function editor(t){
  const images=[],frames=[]
  const original={Image:globalThis.Image,requestAnimationFrame:globalThis.requestAnimationFrame}
  globalThis.Image=class {
    constructor(){images.push(this)}
  }
  globalThis.requestAnimationFrame=fn=>frames.push(fn)
  t.after(()=>{
    for(const [key,value] of Object.entries(original)){
      if(value===undefined)delete globalThis[key]
      else globalThis[key]=value
    }
  })
  return {images,frames}
}

test('a shared textile and an artist map update every panel before one redraw per viewer',t=>{
  const {images,frames}=editor(t)
  let draws=0,other=0
  const refresh=()=>draws++
  const settings={shader:'jersey',normalMap:'data:image/png;base64,AA=='}
  const panels=['body','sleeves','hood'].map(region=>createGarmentMaterial(settings,{type:'hoodie',region,refresh}))
  const preview=createGarmentMaterial(settings,{type:'hoodie',region:'body',refresh:()=>other++})
  assert.deepEqual(images.map(i=>i.src),['/textiles/fleece.png',settings.normalMap])
  const versions=panels.map(m=>m.version)
  for(const image of images)image.onload()
  for(const m of [...panels,preview]){
    const u=garmentUniforms(m)
    assert.ok(u.g_swatchSet.value&&u.g_normalMapSet.value)
    assert.equal(u.g_swatch.value,garmentUniforms(preview).g_swatch.value)
  }
  assert.deepEqual(panels.map(m=>m.version),versions)
  assert.equal(draws,0)
  assert.equal(frames.length,1)
  panels[0].dispose()
  frames.shift()()
  assert.deepEqual([draws,other],[1,1])
  const late=createGarmentMaterial(settings,{type:'hoodie',region:'body',refresh})
  assert.equal(garmentUniforms(late).g_swatchSet.value,true)
  assert.equal(images.length,2)
  assert.equal(frames.length,0)
  for(const m of [...panels.slice(1),preview,late])m.dispose()
})

test('swapping or disposing a panel before its scheduled redraw drops stale loads',t=>{
  const {images,frames}=editor(t)
  let draws=0,releases=0
  const refresh=()=>draws++
  const options={type:'hoodie',region:'body',refresh}
  const a=createGarmentMaterial({shader:'jersey'},options)
  const b=createGarmentMaterial({shader:'jersey'},options)
  images[0].onload()
  garmentUniforms(a).g_swatch.value.addEventListener('dispose',()=>releases++)
  a.dispose()
  assert.equal(releases,0)
  updateGarmentMaterial(b,{shader:'woven'},options)
  assert.equal(releases,1)
  frames.shift()()
  assert.equal(draws,0)
  updateGarmentMaterial(b,{shader:'jersey'},options)
  images[1].onload()
  frames.shift()()
  assert.equal(draws,1)
  b.dispose()
})

test('an abandoned load cannot repaint a replacement using the same URL',t=>{
  const {images,frames}=editor(t)
  const options={type:'hoodie',region:'hood',refresh:()=>assert.fail('stale redraw')}
  createGarmentMaterial({shader:'jersey'},options).dispose()
  const next=createGarmentMaterial({shader:'jersey'},options)
  images[0].onload()
  assert.equal(garmentUniforms(next).g_swatchSet.value,false)
  assert.equal(frames.length,0)
  images[1].onload()
  assert.equal(garmentUniforms(next).g_swatchSet.value,true)
  next.dispose()
  frames.shift()()
})
