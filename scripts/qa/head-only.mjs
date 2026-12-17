import {chromium} from 'playwright-core'
import {mkdir,writeFile,readFile} from 'node:fs/promises'
import assert from 'node:assert/strict'
import {synthetic} from '../conform/custom/fixture.mjs'
import {rig} from './shape.mjs'
import {customKeypoints} from '../../src/conform/custom/index.js'
const port=process.env.PORT||5848,out='output/qa/custom-'+port+'/head/'
await mkdir(out,{recursive:true})
const b=await rig()
const {positions,triangles,keypoints}=synthetic(b,{kind:'head',tilt:true,offset:0,step:.23,faceShape:.5})
const markers=keypoints.filter(k=>customKeypoints.some(q=>q.index===k.index&&q.region==='head'&&[1,4,5,21,22,33,43,52,59].includes(+q.name.slice(1))))
let obj='o Head\n'
for(let i=0;i<positions.length;i+=3)obj+='v '+positions[i]+' '+positions[i+1]+' '+positions[i+2]+'\n'
for(let i=0;i<triangles.length;i+=3)obj+='f '+(triangles[i]+1)+' '+(triangles[i+1]+1)+' '+(triangles[i+2]+1)+'\n'
await writeFile(out+'surface.obj',obj)
await writeFile(out+'markers.json',JSON.stringify(markers))
const browser=await chromium.launch({channel:'chrome',headless:true})
const p=await browser.newPage({viewport:{width:1440,height:952},acceptDownloads:true})
p.setDefaultTimeout(40000)
const result={errors:[]}
p.on('pageerror',e=>{console.error(e);result.errors.push(e.message)})
p.on('console',m=>{if(m.type()==='error'){console.error(m.text());result.errors.push(m.text())}})
const dialog=p.locator('.custom-window')
const btn=name=>dialog.getByRole('button',{name,exact:true})
const click=name=>btn(name).click()
const shot=id=>p.screenshot({path:out+id+'.jpg',quality:90})
const state=()=>p.evaluate(async()=>{
 const m=forma.model,s=forma.s
 const sum=async a=>[...new Uint8Array(await crypto.subtle.digest('SHA-256',a))].map(t=>t.toString(16).padStart(2,'0')).join('')
 return {head:s.head.preset,mesh:await sum(m.restPositions.slice(0,24049*3)),body:await sum(m.restPositions.slice(24049*3)),
   bodyFile:s.attachments.body?.id,pose:s.pose,look:JSON.stringify(s.look),shape:await sum(m.raw),face:s.attachments.face?.id}
})
const upload=async(name,path)=>{
 const next=p.waitForEvent('filechooser')
 await click(name);await (await next).setFiles(path)
}
const settled=async()=>{
 await p.waitForFunction(()=>!forma.loading&&!document.querySelector('.custom-window[aria-busy=true]'))
 if(await p.locator('.scan-status.issue').count())throw Error(await p.locator('.scan-status').textContent())
}
try{
 await p.goto('http://127.0.0.1:'+port+'/?preset=asian&motion=off&qa=1&import=custom')
 await dialog.waitFor()
 const start=result.before=await state()
 await click('Head only')
 await upload('Choose head scan',out+'surface.obj')
 await dialog.getByLabel('Target height in cm').waitFor()
 assert.ok(await btn('Run fit').isDisabled())
 await click('Points')
 await upload('Load points',out+'markers.json')
 await p.waitForFunction(()=>!document.querySelector('.scan-actions .primary')?.disabled)
 await click('Preview alignment');await settled()
 await shot('aligned')
 await click('Run fit');await settled()
 await p.waitForFunction(()=>!document.querySelector('.scan-modes [data-id="error"]').disabled)
 await click('Distance');await p.waitForTimeout(110);await shot('distance')
 const dl=p.waitForEvent('download')
 await click('Download fit report')
 const file=await dl;await file.saveAs(out+'fit.json')
 const fit=JSON.parse(await readFile(out+'fit.json','utf8'))
 assert.equal(fit.diagnostics.faceSolved,true);assert.equal(fit.distances.count,24049)
 assert.ok(fit.diagnostics.reconstructed.rmsMm<.8)
 await click('Apply fit');await settled()
 const after=result.after=await state()
 assert.equal(after.pose,start.pose);assert.equal(after.look,start.look)
 assert.equal(after.bodyFile,start.bodyFile);assert.equal(after.shape,start.shape);assert.equal(after.body,start.body)
 assert.ok(after.face&&after.head!==start.head&&after.mesh!==start.mesh)
 await shot('head')
 await p.getByRole('button',{name:'Undo (⌘Z)',exact:true}).click();await settled()
 assert.deepEqual(await state(),start)
 await p.getByRole('button',{name:'Redo (⇧⌘Z)',exact:true}).click();await settled()
 assert.deepEqual(await state(),after)
 console.log('PASS · tilted head, point registration, face only, unchanged body, undo and redo',fit.diagnostics.reconstructed.rmsMm)
 assert.deepEqual(result.errors,[])
}catch(e){await shot('failure');throw e}
finally{await writeFile(out+'report.json',JSON.stringify(result,null,2));await browser.close()}
