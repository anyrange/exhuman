import {exportTextureSize} from './settings-controls.mjs'
import {studio} from './material-mode.mjs'
import {chromium} from 'playwright-core'
import {mkdir,writeFile,readFile} from 'node:fs/promises'
import {createHash} from 'node:crypto'
import {unzipSync} from 'fflate'
import assert from 'node:assert/strict'
import {makeupTypes,maskList,namedMakeup,skinLinear,shiftFoundation} from '../../src/portrait/makeup.js'
const port=process.env.PORT||5848,out='output/qa/makeup-'+port+'/'
const url='http://127.0.0.1:'+port+'/?qa=1&preset=ue:Jelena&tab=Style&tool=Makeup&motion=off'
await mkdir(out,{recursive:true})
const browser=await chromium.launch({channel:'chrome',headless:true})
const results={errors:[],patterns:{},palette:[],controls:[],bake:{}}
const open=async()=>{
 const p=await browser.newPage({acceptDownloads:true,viewport:{width:1496,height:948}})
 p.setDefaultTimeout(30000)
 p.on('pageerror',e=>{console.error(e.message);results.errors.push(e.message)})
 p.on('console',m=>{if(m.type()==='error'){console.error(m.text().slice(0,560));results.errors.push(m.text())}})
 return p
}
const p=await open()
const panel=p.locator('.makeup-panel')
const wait=async(page=p)=>{
 await page.waitForFunction(()=>window.forma?.model&&!forma.loading&&document.documentElement.dataset.ready==='true')
 await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))))
}
const btn=(name,page=p)=>page.getByRole('button',{name,exact:true})
const click=async(name,source=panel)=>{await btn(name,source).click();await wait()}
const shot=id=>p.screenshot({path:out+id+'.jpg',quality:94})
const state=(page=p)=>page.evaluate(()=>forma.s.look.creatorMakeup)
const sha=b=>createHash('sha256').update(b).digest('hex')
// Read WebGL directly. The editor's HTML export notification overlaps
// the canvas bounds for a few seconds after a successful download.
const frame=async(page=p)=>page.evaluate(async()=>{
  const gl=forma.stage.renderer.getContext()
  const w=gl.drawingBufferWidth,h=gl.drawingBufferHeight
  const bytes=new Uint8Array(w*h*4)
  forma.stage.render()
  gl.readPixels(0,0,w,h,gl.RGBA,gl.UNSIGNED_BYTE,bytes)
  return [...new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))].map(v=>v.toString(16).padStart(2,'0')).join('')
})
async function get(label,tag=''){
 await btn('Export').click()
 if(label!=='Editable project')await exportTextureSize(p,'1024')
 const event=p.waitForEvent('download')
 await p.locator('.action-row').filter({has:p.getByText(label,{exact:true})}).click()
 const d=await event,file=out+tag+d.suggestedFilename()
 await d.saveAs(file);await wait()
 return file
}
async function bake(tag){
 const path=await get('Face textures',tag+'-')
 const files=unzipSync(await readFile(path))
 const [face]=JSON.parse(new TextDecoder().decode(files['materials.json'])).tiles
 const values=results.bake[tag]={}
 for(const [key,{filename}] of Object.entries(face.maps)){
   assert.ok(files[filename].length>1000)
   values[key]=sha(files[filename])
   await writeFile(out+tag+'-'+key+'.png',files[filename])
 }
 return values
}
try{
 await p.goto(url);await wait();await studio(p)
 assert.deepEqual(await state(),namedMakeup('ue:Jelena'))
 assert.equal(await panel.locator('[data-layer]').count(),4)
 await shot('jelena')
 const stock=await frame()
 const stockBake=await bake('character')
 await click('Remove all')
 const clean=await frame()
 const plain=await bake('bare-material')
 assert.notEqual(clean,stock)
 assert.equal(plain.Metallic,undefined)
 assert.notEqual(stockBake.BaseColor,plain.BaseColor)
 assert.notEqual(stockBake.Roughness,plain.Roughness)
 assert.deepEqual(maskList(await state()),[])
 // Removing paint must restore the unpainted surface.
 assert.ok(await p.evaluate(()=>{
   const f=forma.stage.figure
   return !f.surface.makeup.enabled&&!!f.mesh.geometry.attributes.position
 }))
 await shot('clean')
 for(const [group,types] of Object.entries(makeupTypes)){
   const seen=results.patterns[group]={None:clean}
   for(const id of types.slice(1)){
     await click(group+' · '+id.replace(/[A-Z]/g,(c,i)=>(i?' ':'')+c))
     assert.equal((await state())[group].Type,id)
     assert.equal(await p.evaluate(()=>!!forma.stage.figure.mesh.geometry.userData.toWelded),true)
     seen[id]=await frame()
   }
   assert.equal(new Set(Object.values(seen)).size,types.length)
   await click(group+' · None')
   assert.equal(await frame(),clean)
   console.log('PASS · '+group+' '+types.length+' distinct views')
 }
 await click('Character makeup')
 await panel.locator('[data-layer=Foundation] .tlabel').click();await wait()
 assert.equal(await panel.locator('.mk-palette button').count(),35)
 const skin=skinLinear(await p.evaluate(()=>forma.s.look))
 for(let i=0;i<35;i++){
   await click('Foundation shade '+(i+1))
   const f=(await state()).Foundation
   assert.equal(f.PresetIndex,i)
   const expected=shiftFoundation(skin,i)
   for(let k=0;k<4;k++)assert.ok(Math.abs(expected[k]-f.Color[k])<1e-6)
   results.palette.push(f.Color)
 }
 assert.equal(new Set(results.palette.map(x=>JSON.stringify(x))).size,35)
 console.log('PASS · 35 swatches')
 await click('Foundation shade 10')
 await shot('palette')
 for(const group of ['Foundation','Eyes','Blush','Lips']){
   const container=panel.locator('[data-layer='+group+']')
   const ranges=await container.locator('input[type=range]').all()
   for(const slider of ranges){
     const key=await slider.getAttribute('aria-label')
     await slider.press('Home');await wait()
     assert.equal(Number(await slider.inputValue()),0,key)
     await slider.press('End');await wait()
     assert.equal(Number(await slider.inputValue()),1,key)
     results.controls.push(key)
   }
 }
 assert.deepEqual(results.controls,[
   'Foundation intensity','Foundation roughness','Foundation concealer',
   'Eyes roughness','Eyes opacity','Eyes edge definition','Eyes secondary strength','Eyes metalness',
   'Blush intensity','Blush roughness','Lips roughness','Lips opacity','Lips metalness'
 ])
 const before=await state()
 const color=panel.locator('[data-layer=Foundation] input[type=color]')
 await color.evaluate(el=>{el.value='#be786e';el.dispatchEvent(new Event('input',{bubbles:true}));el.dispatchEvent(new Event('change',{bubbles:true}))})
 await wait()
 const changed=await state()
 assert.equal(changed.Foundation.PresetIndex,-1)
 await click('Undo (⌘Z)',p);assert.deepEqual(await state(),before)
 await click('Redo (⇧⌘Z)',p);assert.deepEqual(await state(),changed)
 await click('Character makeup')
 await click('Eyes · Cat Eye');await click('Blush · Apple');await click('Lips · Hollywood')
 const custom=await state(),maps=await bake('custom')
 assert.ok(maps.Metallic&&maps.Metallic!==stockBake.Metallic)
 const document=await get('Editable project')
 const other=await open();await other.goto(url);await wait(other);await studio(other)
 const event=other.waitForEvent('filechooser')
 await btn('Import',other).click();await (await event).setFiles(document)
 await other.waitForFunction(()=>!forma.loading&&forma.s.look.creatorMakeup?.Eyes.Type==='CatEye');await wait(other)
 assert.deepEqual(await state(other),custom)
 await shot('custom')
 results.reopened=await state(other)
 assert.deepEqual(results.errors,[])
 console.log('PASS · endpoint edits, colors, undo, redo, albedo, roughness, metallic, and clean project import')
}catch(e){
 await shot('failure');throw e
}finally{
 await writeFile(out+'report.json',JSON.stringify(results,null,2))
 await browser.close()
}
