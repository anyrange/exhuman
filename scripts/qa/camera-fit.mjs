import {chromium} from 'playwright-core'
import {mkdir,writeFile,readFile} from 'node:fs/promises'
import assert from 'node:assert/strict'
const port=process.env.PORT||5848,out='output/qa/custom-'+port+'/camera/'
await mkdir(out,{recursive:true})
const browser=await chromium.launch({channel:'chrome',headless:true})
const p=await browser.newPage({viewport:{width:1440,height:952},acceptDownloads:true})
p.setDefaultTimeout(60000)
const result={errors:[]}
p.on('pageerror',e=>{console.error(e);result.errors.push(e.message)})
p.on('console',m=>{if(m.type()==='error'){console.error(m.text());result.errors.push(m.text())}})
const dialog=p.locator('.custom-window')
const btn=name=>dialog.getByRole('button',{name,exact:true})
const click=name=>btn(name).click()
const shot=id=>p.screenshot({path:out+id+'.jpg',quality:90})
const settle=async()=>{
 await p.waitForFunction(()=>!forma.loading&&!document.querySelector('.custom-window[aria-busy=true]'))
 if(await p.locator('.scan-status.issue').count())throw Error(await p.locator('.scan-status').textContent())
 await p.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r()))))
}
const upload=async(name,path)=>{
 const next=p.waitForEvent('filechooser')
 await click(name);await (await next).setFiles(path);await settle()
}
const download=async(name,file)=>{
 const next=p.waitForEvent('download')
 await click(name);await (await next).saveAs(out+file)
 return JSON.parse(await readFile(out+file,'utf8'))
}
const go=async type=>{
 await p.goto('http://127.0.0.1:'+port+'/?preset=asian&motion=off&qa=1&import=custom&example='+type)
 await dialog.waitFor();await btn('Points').waitFor();await settle()
}
const drag=async (x,y,dx,dy)=>{
 await p.mouse.move(x,y);await p.mouse.down()
 await p.mouse.move(x+dx,y+dy,{steps:6});await p.mouse.up();await settle()
}
try{
 await go('camera')
 await dialog.locator('.scan-pin').first().waitFor()
 assert.equal(await dialog.locator('.scan-pin').count(),16)
 await shot('locked')
 const start=await download('Save views','one.json')
 const [v]=start.viewports
 assert.equal(v.landmarks.length,16)
 const marker=dialog.locator('.scan-pin').last(),box=await marker.boundingBox()
 const field=dialog.getByLabel('X target in pixels')
 const x=Number(await field.inputValue())
 await drag(box.x+box.width*.5,box.y+box.height*.5,11,-10)
 assert.ok(Number(await field.inputValue())>x+3)
 await click('Undo marker edit');assert.equal(+await field.inputValue(),x)
 await click('Remove point');await settle()
 assert.equal(await dialog.locator('.scan-pin').count(),15)
 await dialog.locator('canvas').click({position:{x:Math.round(box.x+box.width*.5-(await dialog.locator('canvas').boundingBox()).x),y:Math.round(box.y+box.height*.5-(await dialog.locator('canvas').boundingBox()).y)}})
 await settle();assert.equal(await dialog.locator('.scan-pin').count(),16)
 await click('Free orbit');await click('View from the side');await click('Lock this view');await settle()
 assert.equal(await dialog.locator('.scan-pin').count(),0)
 await dialog.locator('canvas').click({position:{x:302,y:300}})
 await settle()
 const both=await download('Save views','two.json')
 assert.equal(both.viewports.length,2);assert.equal(both.viewports[1].landmarks.length,1)
 assert.notDeepEqual(both.viewports[0].projectionMatrix,both.viewports[1].projectionMatrix)
 await click('Delete this view')
 await upload('Load views',out+'one.json')
 await p.setViewportSize({width:1014,height:724});await settle()
 await shot('resized');assert.equal(await dialog.locator('.scan-pin').count(),16)
 await click('Preview alignment');await settle()
 await click('Run fit');await settle()
 const fit=await download('Download fit report','head.json')
 assert.equal(fit.keypoints.length,0);assert.equal(fit.diagnostics.faceSolved,true)
 assert.equal(fit.diagnostics.camera.rayHits,16);assert.ok(fit.diagnostics.camera.reconstructed.rmsPixels<.6)
 result.head=fit.diagnostics.camera
 assert.ok(fit.diagnostics.reconstructed.rmsMm<.8)
 await shot('final');console.log('PASS · face camera',JSON.stringify(result.head))
 await p.setViewportSize({width:1440,height:952})
 await go('1');await click('Points');await click('Camera views');await click('Lock this view')
 await click('Joint')
 const target=dialog.getByLabel('Camera landmark',{exact:true})
 await target.selectOption({label:'pelvis'});await settle()
 const place=async offset=>{
   const ring=await dialog.locator('.scan-dot.active').boundingBox()
   await p.mouse.click(ring.x+ring.width*.5+offset,ring.y+ring.height*.5+2)
   await settle()
 }
 await place(7);await click('Surface');await settle()
 await place(-4);await click('Solve');await settle()
 assert.equal(await dialog.getByLabel('Body 2D weight').inputValue(),'1')
 await click('Run fit');await settle()
 const body=await download('Download fit report','body.json')
 assert.equal(body.diagnostics.camera.fit.projected,2);assert.ok(body.diagnostics.camera.fit.rmsNdc<.08)
 result.body=body.diagnostics.camera
 assert.equal(body.viewports.length,1)
 assert.equal(body.diagnostics.camera.fit.landmarks,0)
 assert.equal(body.diagnostics.camera.curves,0)
 await click('Points');await settle();await shot('body')
 assert.equal(await dialog.locator('.scan-pin').count(),2)
 console.log('PASS · joint and surface camera',JSON.stringify(result.body))
 assert.deepEqual(result.errors,[])
}catch(e){await shot('failure');throw e}
finally{await writeFile(out+'report.json',JSON.stringify(result,null,2));await browser.close()}
