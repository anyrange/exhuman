import {chromium} from 'playwright-core'
import assert from 'node:assert/strict'
import {unzipSync} from 'fflate'
import {mkdir,readFile,writeFile} from 'node:fs/promises'
import {readOBJ} from '../../src/conform/geometry.js'
import {slots} from '../../src/conform/topology.js'

const port=process.env.PORT||5848
const root='http://127.0.0.1:'+port+'/'
const out='./output/qa/conform-'+port+'/'
await mkdir(out,{recursive:true})
const result={errors:[]}
const browser=await chromium.launch({channel:'chrome',headless:true})
const page=await browser.newPage({viewport:{width:1460,height:940},acceptDownloads:true})
page.setDefaultTimeout(40000)
page.on('pageerror',e=>{console.error(e);result.errors.push(e.message)})
page.on('console',m=>{if(m.type()==='error'){console.error(m.text());result.errors.push(m.text())}})
page.on('response',r=>{if(r.status()>=400)console.error(r.url(),r.status())})
const ready=()=>page.waitForFunction(()=>window.forma&&!forma.loading&&document.documentElement.dataset.ready==='true')
const btn=name=>page.getByRole('button',{name,exact:true})
const click=name=>btn(name).click()
const idle=()=>page.waitForFunction(()=>!document.querySelector('dialog.in-progress')&&!forma.loading)
const toggle=label=>page.locator('dialog label.toggle').filter({hasText:label}).locator('.tlabel').click()
const state=()=>page.evaluate(()=>{
 const {s,model:m}=forma
 return {name:s.name,preset:s.preset,face:s.head.preset,fit:s.head.templateFit?.length,
   mesh:s.attachments.body?.id,pose:s.pose,targets:s.targets,stature:m.stature,measures:Array.from(m.values),
   sample:Array.from(m.restPositions.filter((x,i)=>i%277===0)),fixed:forma.fixed}
})
async function checkPoint(order){
 const sample=await page.evaluate(()=>Array.from(forma.model.restPositions.filter((x,i)=>i%277===0)))
 return sample.reduce((mx,x,i)=>Math.max(mx,Math.abs(x-order[i])*1000),0)
}
async function save(btnName,custom){
 const pending=page.waitForEvent('download')
 if(custom)await custom()
 else await click(btnName)
 const d=await pending,f=out+d.suggestedFilename()
 await d.saveAs(f);await idle()
 return f
}
async function upload(name,item){
 const chosen=page.waitForEvent('filechooser')
 await click(name)
 await (await chosen).setFiles(item)
 await idle()
}
const mesh=(slot,path)=>upload('Choose '+slots[slot].toLowerCase()+' mesh',path)
const status=()=>page.locator('.conform-status').innerText()
async function apply(){
 assert.equal(await btn('Conform').isEnabled(),true,await status())
 await click('Conform');await idle()
 if(await page.getByRole('dialog').count())throw Error('Conform failed · '+await status())
 await ready()
}
try{
 await page.goto(root+'?qa=1&preset=asian&motion=off')
 await ready()
 const before=await state()
 const original=before.sample
 await click('Conform mesh')
 const zip=await save('Template meshes')
 const files=unzipSync(await readFile(zip))
 for(const slot of Object.keys(slots)){
   const key=slot+'.obj'
   const g=readOBJ(files[key])
   if(!g.triangles.length)throw Error('empty '+slot)
   await writeFile(out+key,files[key])
 }
 console.log('six neutral templates',zip)
 await mesh('body',out+'teeth.obj')
 assert.equal(await btn('Conform').isEnabled(),false)
 result.rejected=await status()
 await click('Clear body')
 await mesh('combined',out+'combined.obj')
 await page.screenshot({path:out+'ready.png'})
 console.log(await status())
 await apply()
 result.combined=await page.evaluate(()=>forma.lastConform)
 const after=await state()
 result.combinedMaxMm=await checkPoint(original)
 console.log('full model',result.combinedMaxMm,after.fit,after.mesh)
 assert.equal(after.fit,22);assert.ok(after.mesh)
 assert.deepEqual(after.targets,{})
 assert.equal(after.pose,before.pose)
 assert.ok(result.combinedMaxMm<.02)
 await page.screenshot({path:out+'after.png'})
 await click('Undo (⌘Z)');await ready()
 assert.equal((await state()).preset,'asian')
 assert.ok(await checkPoint(original)<.001)
 await click('Redo (⇧⌘Z)');await ready()
 assert.equal((await state()).mesh,after.mesh)
 const path=await save('',async()=>{
   await click('Export')
   await page.getByRole('button',{name:/Editable project/}).click()
 })
 const fresh=await browser.newPage({viewport:{width:1460,height:940}})
 fresh.on('pageerror',e=>result.errors.push(e.message))
 await fresh.goto(root+'?qa=1&source=creator&motion=off')
 await fresh.waitForFunction(()=>window.forma&&!forma.loading,null,{timeout:40000})
 const pc=fresh.waitForEvent('filechooser')
 await fresh.getByRole('button',{name:'Import',exact:true}).click()
 await (await pc).setFiles(path)
 await fresh.waitForFunction(id=>!forma.loading&&forma.s.attachments.body?.id===id,after.mesh,{timeout:30000})
 const reopened=await fresh.evaluate(()=>({sample:Array.from(forma.model.restPositions.filter((x,i)=>i%277===0)),fit:forma.s.head.templateFit?.length,face:forma.s.head.preset}))
 assert.equal(reopened.fit,22);assert.equal(reopened.face,after.face)
 result.reopenedMaxMm=await checkPoint(reopened.sample)
 assert.ok(result.reopenedMaxMm<.001)
 await fresh.close()
 console.log('new session',result.reopenedMaxMm)
 await click('Conform mesh')
 for(const slot of ['head','teeth','eyeLeft','eyeRight','body'])await mesh(slot,out+slot+'.obj')
 await toggle('Translation')
 await page.screenshot({path:out+'parts.png'})
 await apply()
 result.parts=await page.evaluate(()=>forma.lastConform)
 const third=await state()
 assert.equal(third.fit,22);assert.ok(third.mesh)
 console.log('parts',third.stature)
 await click('Conform mesh')
 await mesh('eyeRight',out+'eyeRight.obj')
 await apply()
 result.eye=await page.evaluate(()=>forma.lastConform)
 result.eyeMaxMm=await checkPoint(third.sample)
 assert.ok(result.eyeMaxMm<.01)
 await page.goto(root+'?qa=1&preset=ue:f_med_nrw&motion=off')
 await ready()
 const fixed=await state()
 assert.ok(fixed.fixed)
 await click('Fit parametric body');await ready()
 const converted=await state()
 result.convertedMaxMm=await checkPoint(fixed.sample)
 assert.ok(result.convertedMaxMm<.02&&!converted.fixed&&converted.mesh)
 await click('Undo (⌘Z)');await ready();assert.ok((await state()).fixed)
 console.log('fixed to fitted',result.convertedMaxMm)
 assert.deepEqual(result.errors,[])
} catch(e){
 console.error(e)
 await page.screenshot({path:out+'failure.png'})
 console.error(await page.evaluate(()=>[document.querySelector('.toast')?.textContent,document.querySelector('.conform-status')?.textContent]))
 result.failure=e.message
 process.exitCode=1
}finally{
 await writeFile(out+'checks.json',JSON.stringify(result,null,2))
 await browser.close()
}
