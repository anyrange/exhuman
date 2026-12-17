// Exercise the visible state menu and independent component importer.
import {chromium} from 'playwright-core'
import {mkdir,writeFile,readFile} from 'node:fs/promises'
import {createHash} from 'node:crypto'
import assert from 'node:assert/strict'
import {unzipSync} from 'fflate'
import {readBodyState,readFaceState} from '../../src/state/binary.js'
import {originalBytes} from '../../src/state/source.js'
const port=process.env.PORT||5848,out='output/qa/state-'+port+'/',url='http://127.0.0.1:'+port+'/'
await mkdir(out,{recursive:true})
const browser=await chromium.launch({channel:'chrome'})
const report={port,errors:[],stages:[]}
let p
const ready=()=>p.waitForFunction(()=>window.forma&&!forma.loading&&document.documentElement.dataset.ready==='true',null,{timeout:45000})
const button=name=>p.getByRole('button',{name,exact:true})
const click=async name=>{await button(name).click();await ready()}
const open=async (preset,opts='')=>{
 p=await browser.newPage({viewport:{width:1560,height:1000},acceptDownloads:true,reducedMotion:'reduce'})
 p.setDefaultTimeout(14000)
 p.on('pageerror',e=>{console.log('page',e.message);report.errors.push(e.message)})
 p.on('console',m=>{if(m.type()==='error'){report.errors.push(m.text());console.log(m.text().slice(0,240))}})
 await p.goto(url+'?qa=1&motion=off&preset='+preset+opts)
 await ready()
}
const surface=async()=>p.evaluate(()=>{
  const m=forma.model
  if(!m.head.coupled)throw Error('Expected the coupled face projection.')
  return Array.from(m.restPositions.subarray(0,3*24049))
})
const observe=async step=>{
 const x=await p.evaluate(async()=>{
   const c=forma,b=c.runtime.root,s=c.s,mesh=c.model.restPositions
   const hash=async a=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',a))).map(x=>x.toString(16).padStart(2,'0')).join('')
   return {preset:s.preset,head:s.head.preset,targets:s.targets,delta:s.bodyDelta,markers:b.head.markers(s.head).length,
     symmetry:s.head.symmetry,attached:Object.keys(s.attachments),body:await hash(mesh),face:await hash(b.head.neutral(s.head).modelVertices),
     undo:c.undo.length,raw:await hash(c.model.raw),gl:c.stage.renderer.getContext().getError(),tab:c.tab,sub:c.sub}
 })
 console.log(step,x.head.slice(0,10),Object.keys(x.targets),x.markers,x.symmetry,x.body.slice(-6),x.face.slice(-6))
 assert.equal(x.gl,0);report.stages.push({step,...x});return x
}
const save=async(label,file)=>{
 await button('Export').click()
 const row=p.locator('.action-row').filter({has:p.getByText(label,{exact:true})})
 await row.scrollIntoViewIfNeeded()
 if(file==='ada.body')await p.locator('.export-window').screenshot({path:out+'menu.png'})
 const next=p.waitForEvent('download',{timeout:45000})
 await row.click()
 const down=await next
 await down.saveAs(out+file)
 await ready()
 return readFile(out+file)
}
const load=async file=>{
 const picker=p.waitForEvent('filechooser')
 const start=await p.evaluate(()=>forma.undo.length)
 await button('Import').click()
 await (await picker).setFiles(out+file)
 await p.waitForFunction(n=>!forma.loading&&forma.undo.length>n,start)
 await ready()
}
const same=(a,b)=>assert(a.equals(b),'file bytes changed')
const diff=(a,b)=>a.reduce((d,x,i)=>Math.max(d,Math.abs(x-b[i])),0)
const hash=a=>createHash('sha256').update(a).digest('hex')
try{
 await open('ue:Ada','&tab=Face&tool=Sculpt&focus=head')
 const initial=await observe('original')
 const body=await save('Body state','ada.body'),face=await save('Face state','ada.face')
 same(body,await originalBytes('ue:Ada','body'))
 same(face,await originalBytes('ue:Ada','face'))
 const a=await observe('unchanged')
 assert.equal(a.body,initial.body);assert.equal(a.face,initial.face)
 const depth=p.getByRole('spinbutton',{name:'Depth value',exact:true})
 await depth.fill('4.35');await depth.press('Enter');await ready()
 await p.locator('label.toggle').filter({hasText:'Symmetry'}).click();await ready()
 await p.getByRole('combobox',{name:'Landmark'}).selectOption('landmark_69')
 await click('Remove')
 const shaped=await observe('edited face')
 assert.notEqual(shaped.face,initial.face);assert.equal(shaped.symmetry,false);assert.equal(shaped.markers,78)
 const changeFace=await save('Face state','edit.face')
 const f=readFaceState(changeFace)
 assert.equal(f.markers.length,78);assert.equal(f.symmetry,false);assert.equal(f.version,3)
 same(await save('Body state','isolated.body'),body)
 await click('Body')
 const group=p.locator('.fields .param[data-control="4"]'),summary=group.locator('xpath=ancestor::details[1]')
 if(await summary.count()&&!await summary.evaluate(el=>el.open))await summary.locator('summary').first().click()
 await group.locator('.track').click();await p.keyboard.insertText('65');await p.keyboard.press('Enter');await ready()
 const edited=await observe('edited both'),expectedSurface=await surface()
 assert.equal(edited.targets[4],65);assert.equal(edited.face,shaped.face)
 const changeBody=await save('Body state','edit.body')
 const pairedFace=await save('Face state','pair.face')
 const pair=readFaceState(pairedFace)
 assert.notEqual(hash(pair.normals),hash(f.normals))
 assert.equal(hash(pair.points),hash(f.points))
 const b=readBodyState(changeBody)
 assert.equal(b.version,15);assert(b.targets.some(([k])=>k==='Waist'))
 await p.close()
 await open('asian','&tab=Body&tool=Params')
 const prior=await observe('fresh tab')
 await load('edit.body')
 const bodyOnly=await observe('applied body')
 assert.equal(bodyOnly.face,prior.face)
 assert(Math.abs(bodyOnly.targets[4]-65)<.001);assert.equal(bodyOnly.tab,'Body')
 await load('edit.face')
 const applied=await observe('applied face')
 report.weldedMM=diff(expectedSurface,await surface())*1000
 console.log('restored 24,049 displayed vertices',report.weldedMM,'mm per-axis peak')
 assert(report.weldedMM<.01)
 assert.equal(applied.markers,78);assert.equal(applied.symmetry,false);assert.equal(applied.tab,'Face')
 assert.equal(bodyOnly.raw,applied.raw)
 const points=await p.evaluate(()=>Array.from(forma.body.head.neutral(forma.s.head).modelVertices))
 report.errorMM=diff(points,f.points)*10
 assert(report.errorMM<.005)
 await p.locator('.fields').first().screenshot({path:out+'landmarks.png'})
 same(await save('Body state','reopened.body'),changeBody)
 same(await save('Face state','reopened.face'),pairedFace)
 await click('Undo (⌘Z)')
 assert.equal((await observe('undo')).face,prior.face)
 await click('Redo (⇧⌘Z)')
 assert.equal((await observe('redo')).face,applied.face)
 const project=await save('Editable project','paired.ultrahuman')
 const files=unzipSync(new Uint8Array(project))
 for(const data of [changeBody,changeFace])same(data,files['assets/'+hash(data)])
 await p.close()
 await open('ue:Jelena')
 await load('paired.ultrahuman')
 const fresh=await observe('project')
 assert.equal(fresh.face,applied.face);assert.equal(fresh.body,applied.body)
 same(await save('Face state','project.face'),pairedFace)
 same(await save('Body state','project.body'),changeBody)
 assert.deepEqual(report.errors,[])
 console.log('PASS',report.errorMM,'mm')
}catch(e){
 if(!p.isClosed())console.log('Failure:',await p.evaluate(()=>[document.querySelector('.toast')?.textContent,window.forma?.tab,window.forma?.sub,document.querySelector('.busy')?.textContent?.slice(0,140)]))
 throw e
}finally{
 await writeFile(out+'report.json',JSON.stringify(report,null,2))
 await browser.close()
}
