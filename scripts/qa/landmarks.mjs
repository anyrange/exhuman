import assert from 'node:assert/strict'
import {chromium} from 'playwright-core'
import {readFile,writeFile,mkdir} from 'node:fs/promises'
import {readFaceState} from '../../src/state/binary.js'
const port=process.env.PORT||5848,out='output/qa/landmarks-'+port+'/'
await mkdir(out,{recursive:true})
const browser=await chromium.launch({channel:'chrome'})
const p=await browser.newPage({viewport:{width:1560,height:1000},reducedMotion:'reduce'})
const report={errors:[],modes:[]}
p.on('pageerror',e=>{console.error(e.message);report.errors.push(e.message)})
p.on('console',e=>{if(e.type()==='error')report.errors.push(e.text())})
p.setDefaultTimeout(12000)
async function wait(){
 await p.waitForFunction(()=>window.forma?.model&&!forma.loading&&document.documentElement.dataset.ready==='true')
 await p.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))))
 assert.deepEqual(report.errors,[])
}
const shot=name=>p.screenshot({path:out+name+'.jpg',quality:94})
const press=async key=>{await p.keyboard.press(key);await wait()}
const button=async name=>{await p.getByRole('button',{name,exact:true}).click();await wait()}
const point=async id=>{
 const r=await p.locator('[data-mark="'+id+'"]').boundingBox()
 assert.ok(r,id+' is visible')
 return [r.x+r.width*.5,r.y+r.height*.5]
}
async function state(){
 return p.evaluate(async()=>{
   const list=forma.markerList()
   const s=forma.s.head
   const bytes=await crypto.subtle.digest('SHA-256',forma.model.positions)
   return {ids:list.map(m=>m.id),vertices:list.map(m=>m.vertex),sel:forma.marker,sym:s.symmetry,mode:forma.faceTool,undo:forma.undo.length,
     hash:Array.from(new Uint8Array(bytes)).join('.'),orbit:forma.stage.orbit.enabled,pending:!!forma.pending}
 })
}
async function toggle(xy){
 await p.keyboard.down('Control')
 await p.mouse.move(...xy)
 await p.mouse.down()
 await p.mouse.up()
 await p.keyboard.up('Control')
 await wait()
}
async function cancel(xy){
 const before=await state()
 await p.mouse.move(...xy);await p.mouse.down()
 await p.mouse.move(xy[0]+13,xy[1]-14,{steps:4})
 await wait()
 const changed=await state()
 assert.notEqual(changed.hash,before.hash)
 assert.ok(changed.pending)
 await press('Escape')
 await p.mouse.up();await wait()
 const original=await state()
 assert.equal(original.hash,before.hash)
 assert.equal(original.undo,before.undo)
 assert.ok(!original.pending&&original.orbit)
}
try{
 await p.goto('http://127.0.0.1:'+port+'/?qa=1&tab=Face&tool=Sculpt&focus=head&preset=ue:Ada&motion=off')
 await wait()
 await p.locator('label.toggle').filter({hasText:'Symmetry'}).click()
 await wait()
 const base=await state()
 assert.equal(base.sym,false)
 const center=await point(base.sel)
 await cancel(center)
 console.log('PASS · cancelled sculpt preserves shape and history')
 const xy=[center[0]+76,center[1]-152]
 await p.mouse.move(...xy)
 await p.keyboard.down('Control')
 await p.locator('.landmark-probe').waitFor({state:'visible'})
 const id=Number(await p.locator('.landmark-probe').getAttribute('data-vertex'))
 assert.ok(!base.vertices.includes(id))
 await shot('probe')
 await p.mouse.down()
 assert.equal((await state()).ids.length,base.ids.length)
 await p.mouse.up()
 await p.keyboard.up('Control')
 await wait()
 const added=await state()
 report.first=id
 assert.equal(added.vertices.at(-2),id)
 assert.equal(added.vertices.length,base.vertices.length+2)
 assert.equal(added.hash,base.hash)
 assert.equal(added.undo,base.undo+1)
 const pair=added.ids.slice(-2)
 assert.ok(pair.includes(added.sel))
 const pos=await point(added.sel)
 await p.mouse.move(...pos);await p.keyboard.down('Control')
 await p.locator('.head-point.remove-candidate').waitFor({state:'visible'})
 await shot('remove')
 await p.mouse.click(...pos);await p.keyboard.up('Control');await wait()
 const removed=await state()
 assert.deepEqual(removed.vertices,base.vertices)
 assert.equal(removed.hash,base.hash)
 assert.equal(removed.undo,added.undo+1)
 await press('Control+z')
 assert.deepEqual((await state()).vertices,added.vertices)
 await press('Control+Shift+z')
 assert.deepEqual((await state()).vertices,base.vertices)
 await button('Add marker');await p.mouse.click(...xy);await wait()
 const manual=await state()
 assert.deepEqual(manual.vertices,added.vertices)
 await button('Remove')
 assert.deepEqual((await state()).vertices,base.vertices)
 console.log('PASS · preview, Ctrl pair, remove, undo, redo, re-add, manual buttons')
 await toggle(center)
 const single=await state()
 assert.equal(single.vertices.length,base.vertices.length-1)
 await toggle(center)
 const again=await state()
 assert.equal(again.vertices.at(-1),17088)
 assert.equal(again.vertices.length,base.vertices.length)
 assert.equal(again.hash,base.hash)
 assert.equal(again.sel,base.sel)
 await button('Export')
 const down=p.waitForEvent('download')
 await p.locator('.action-row').filter({has:p.getByText('Face state',{exact:true})}).click()
 await (await down).saveAs(out+'landmarks.face')
 await wait()
 const archive=readFaceState(await readFile(out+'landmarks.face'))
 assert.deepEqual(Array.from(archive.markers),again.vertices)
 assert.equal(archive.symmetry,false)
 console.log('PASS · restored center landmark goes last in the saved Creator .face')
 await button('Transform')
 for(const [key,mode] of [['w','move'],['e','rotate'],['r','scale'],['q','screen']]){
   await press(key)
   const s=await state()
   assert.equal(s.mode,mode)
   assert.equal(s.hash,base.hash)
   const handles=await p.locator('[data-handle]').count()
   assert.equal(handles>0,key!=='q')
   report.modes.push([mode,handles])
 }
 await cancel(await point('nose'))
 console.log('PASS · QWER, visible handles, cancelled transform')
 report.total=base.vertices.length
 await shot('final')
}catch(err){await shot('failure');throw err}
finally{
 await writeFile(out+'report.json',JSON.stringify(report,null,2))
 await browser.close()
}
