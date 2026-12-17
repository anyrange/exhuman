import {chromium} from 'playwright-core'
import assert from 'node:assert/strict'
import {mkdir,readFile,writeFile} from 'node:fs/promises'
import {createHash} from 'node:crypto'
import {qualitySet} from '../../src/studio/quality.js'
const port=process.env.PORT||5848,root='http://127.0.0.1:'+port+'/'
const out='./output/qa/quality-'+port+'/'
await mkdir(out,{recursive:true})
const browser=await chromium.launch({headless:true,channel:'chrome'})
const report={errors:[],tests:[]}
const open=async(name='Epic')=>{
  const p=await browser.newPage({acceptDownloads:true,viewport:{width:1440,height:900}})
  p.setDefaultTimeout(76000)
  p.on('pageerror',e=>{report.errors.push(e.message);console.error(e.message)})
  p.on('console',m=>{if(m.type()==='error'){report.errors.push(m.text());console.log(m.text().slice(0,300))}})
  await p.goto(root+'?qa=1&preset=ue:Ada&tab=Style&tool=Scene&focus=head&motion=off&quality='+name)
  await ready(p)
  return p
}
const ready=p=>p.waitForFunction(()=>window.forma&&!forma.loading&&document.documentElement.dataset.ready==='true')
const page=await open()
const btn=(name,p=page)=>p.getByRole('button',{name,exact:true})
const picker=(p=page)=>p.getByRole('combobox',{name:'Rendering quality',exact:true})
const choose=async key=>picker().selectOption(String(key))
const check=async key=>{
  await page.locator('label.toggle').filter({hasText:key}).locator('.tlabel').click()
  await ready(page)
}
const edit=async(name,value)=>{
  const el=page.getByRole('spinbutton',{name:name+' value',exact:true})
  await el.fill(String(value))
  await el.press('Enter')
  await ready(page)
}
const shot=async name=>page.screenshot({path:out+name+'.jpg',quality:92})
const sample=async(name,p=page)=>{
  const stats=await p.evaluate(async()=>{
    const {stage,s}=forma,q=s.look.quality,profile=q&&!q.studio?q.profiles[q.selected]:null
    forma.focus('head',false)
    stage.render()
    const gl=stage.renderer.getContext(),w=gl.canvas.width,h=gl.canvas.height
    const rgba=new Uint8Array(w*h*4)
    gl.readPixels(0,0,w,h,gl.RGBA,gl.UNSIGNED_BYTE,rgba)
    let light=0,opaque=0
    for(let i=0;i<rgba.length;i+=4){
      if(rgba[i+3]>250){light+=rgba[i]+rgba[i+1]+rgba[i+2];opaque++}
    }
    const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',rgba)),v=>v.toString(16).padStart(2,'0')).join('')
    return {...stage.quality.stats,w,h,hash,opaque,light:light/(3*opaque),error:gl.getError(),profile,
      shadows:stage.renderer.shadowMap.enabled,skin:stage.figure.surface.uniforms.skinRenderFlags.value.toArray()}
  })
  assert.equal(stats.error,0)
  assert.ok(stats.opaque>50000&&stats.light>2&&stats.light<250)
  console.log(name,stats.width,stats.height,stats.light.toFixed(3),stats.hash.slice(0,8))
  report.tests.push({name,...stats})
  return stats
}
const settled=async()=>page.waitForFunction(()=>forma.stage.quality.stats.samples===5)
async function screen(name){
  const download=page.waitForEvent('download')
  await btn('Capture PNG').click()
  const dest=out+name+'.png'
  await (await download).saveAs(dest);await ready(page)
  const png=await readFile(dest)
  const result={name,width:png.readUInt32BE(16),height:png.readUInt32BE(20),hash:createHash('sha256').update(png).digest('hex')}
  report.tests.push(result)
  return result
}
async function project(){
  const download=page.waitForEvent('download')
  await btn('Export').click()
  await page.locator('.action-row').filter({has:page.getByText('Editable project',{exact:true})}).click()
  const d=await download,file=out+d.suggestedFilename()
  await d.saveAs(file);await ready(page)
  return file
}
try{
 const base=[]
 for(let i=0;i<3;i++){
   await choose(i)
   const standard=qualitySet().profiles[i]
   const actual=await sample(standard.name)
   assert.deepEqual(actual.profile,standard)
   assert.equal(actual.shadows,i!==2)
   assert.deepEqual(actual.skin,i===2?[0,0]:[1,1])
   for(const [x,n] of [['width','w'],['height','h']])assert.equal(actual[x],Math.round(actual[n]*[1,.7,.5][i]))
   await settled();await shot(standard.name)
   base.push(actual)
 }
 assert.equal(new Set(base.map(x=>x.hash)).size,3)
 await btn('Clone profile').click()
 const rename=page.getByRole('textbox',{name:'Profile name',exact:true})
 assert.equal(await rename.inputValue(),'Medium_Clone')
 await rename.fill('Epic');await rename.press('Enter')
 assert.equal(await rename.inputValue(),'Medium_Clone')
 await rename.fill('Editorial');await rename.press('Enter')
 await edit('Screen percentage',88)
 const custom=await sample('Editor')
 assert.equal(custom.width,Math.round(base[0].w*.88))
 await check('Use screen percentage')
 assert.equal((await sample('full size')).width,base[0].width)
 await check('Use screen percentage')
 await check('Dynamic shadows');await check('Light transmission')
 await check('Subsurface scattering')
 await check('Temporal antialiasing')
 await page.locator('summary').filter({hasText:'Lens and exposure'}).click()
 await edit('Aperture',2.8)
 await edit('Focus distance',96)
 await edit('Bloom',.47)
 await edit('Vignette',.4)
 await edit('Exposure bias',.5)
 await edit('Flare',.15)
 const lens=await sample('lens')
 await check('Depth of field')
 assert.notEqual((await sample('no depth')).hash,lens.hash)
 await check('Depth of field')
 await page.locator('summary').filter({hasText:'Color and motion'}).click()
 await edit('Blue correction',.44)
 await edit('Tone curve',.63)
 await edit('Camera blur',.25);await edit('Blur limit',5)
 const blended=await sample('post')
 await shot('custom')
 assert.notEqual(blended.hash,lens.hash)
 const canvasShot=await screen('custom88')
 await edit('Screen percentage',50)
 const half=await screen('custom50')
 assert.equal(half.width,base[0].w);assert.equal(half.height,base[0].h)
 assert.equal(half.hash,canvasShot.hash)
 await edit('Screen percentage',88)
 const stateFile=await project()
 const other=await open('Studio'),pending=other.waitForEvent('filechooser')
 await btn('Import',other).click();await (await pending).setFiles(stateFile)
 await ready(other)
 const loaded=await sample('reopened',other)
 assert.deepEqual(loaded.profile,blended.profile)
 assert.equal(loaded.hash,blended.hash)
 await other.close()
 await btn('Remove profile').click()
 assert.equal(await picker().inputValue(),'0')
 await btn('Undo (⌘Z)').click();await ready(page)
 assert.deepEqual((await sample('undo deletion')).profile,blended.profile)
 await btn('Redo (⇧⌘Z)').click();await ready(page)
 assert.equal(await picker().inputValue(),'0')
 await btn('Add profile').click()
 assert.equal(await rename.inputValue(),'NewProfile')
 await btn('Add profile').click()
 assert.equal(await rename.inputValue(),'NewProfile_1')
 await btn('Remove profile').click();await choose(3);await btn('Remove profile').click()
 await edit('Screen percentage',68)
 assert.equal((await sample('custom Epic')).width,Math.round(base[0].w*.68))
 await btn('Reset profile').click()
 assert.deepEqual((await sample('reset')).profile,base[0].profile)
 await choose('studio')
 assert.equal((await sample('studio')).processing,false)
 assert.deepEqual(report.errors,[])
}catch(e){
 console.error(e.stack);report.error=e.message;process.exitCode=1
 await page.screenshot({path:out+'failure.png'})
}finally{
 await writeFile(out+'checks.json',JSON.stringify(report,null,2))
 await browser.close()
}
