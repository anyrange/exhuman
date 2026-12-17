import {chromium} from 'playwright-core'
import {mkdir,writeFile} from 'node:fs/promises'
import assert from 'node:assert/strict'
const port=process.env.PORT||5848,dir='output/qa/ordered-'+port+'/',root='http://127.0.0.1:'+port+'/'
await mkdir(dir,{recursive:true})
const browser=await chromium.launch({channel:'chrome'})
const report={port,errors:[],timeline:[]}
const p=await browser.newPage({viewport:{width:1560,height:1000},reducedMotion:'reduce'})
p.setDefaultTimeout(14000)
p.on('pageerror',e=>{report.errors.push(e.message);console.log(e.message.slice(0,170))})
p.on('console',m=>{if(m.type()==='error'){report.errors.push(m.text());console.log(m.text().slice(0,170))}})
const ready=()=>p.waitForFunction(()=>window.forma&&!forma.loading&&document.documentElement.dataset.ready==='true',null,{timeout:50000})
const role=(role,name)=>p.getByRole(role,{name,exact:true})
const click=async name=>{await role('button',name).click();await ready()}
const edit=async(name,value)=>{
 const input=role('spinbutton',name+' value')
 await input.fill(String(value));await input.press('Enter');await ready()
}
const pick=async region=>{await role('combobox','Region').selectOption(region);await ready()}
const observe=async label=>{
 const data=await p.evaluate(async()=>{
  const c=forma,h=c.s.head,m=c.model
  const digest=await crypto.subtle.digest('SHA-256',m.head.anchor)
  return {hash:Array.from(new Uint8Array(digest)).map(x=>x.toString(16).padStart(2,'0')).join(''),steps:(h.appliedBlends||[]).map(x=>[Object.keys(x.blend||{}),Object.keys(x.regionEdits||{}),Object.keys(x.strokes||{})]),
    pending:h.blend,activeEdits:Object.keys(h.strokes||{}),id:c.marker,undo:c.undo.length,gl:c.stage.renderer.getContext().getError()}
 })
 console.log(label,data.id,data.steps.length,data.hash.slice(-9))
 assert.equal(data.gl,0)
 report.timeline.push({label,...data})
 return data
}
async function drag(region,dx,dy,count){
 const mark=p.locator('[data-mark="'+region+'"]')
 const box=await mark.boundingBox()
 assert.ok(box&&box.width>0,region)
 const x=box.x+box.width/2,y=box.y+box.height/2
 assert.equal(await p.evaluate(([x,y])=>document.elementFromPoint(x,y).dataset.mark,[x,y]),region)
 await p.mouse.move(x,y);await p.mouse.down()
 await p.mouse.move(x+dx,y+dy,{steps:count});await p.mouse.up();await ready()
}
async function full(){
 await click('Blend');await pick('global')
 await click('Add source')
 await role('combobox','Source face 1').selectOption('ue:Jelena')
 await edit('Influence',1)
}
const go=async tab=>{
 await p.goto(root+'?qa=1&motion=off&preset=ue:Ada&tab=Face&tool='+tab+'&focus=head')
 await ready()
}
try{
 await go('Sculpt')
 const original=await observe('original')
 await full()
 const baseline=await observe('full blend only')
 await go('Transform')
 assert.equal((await observe('new')).hash,original.hash)
 await pick('nose');await edit('Depth',3.2)
 const first=await observe('moved')
 assert.notEqual(first.hash,original.hash)
 await click('Sculpt');await edit('Depth',4.75)
 const sculpt=await observe('sculpted')
 assert.notEqual(first.hash,sculpt.hash)
 await full()
 const combined=await observe('blend on edited head')
 assert.equal(combined.steps.length,1)
 assert.equal(combined.activeEdits.length,0)
 assert.ok(combined.steps[0][2].includes('landmark_68_pair'))
 const measure=await p.evaluate(()=>forma.body.head.neutral(forma.s.head).modelVertices.length)
 assert.equal(measure,92115)
 await click('Undo (⌘Z)')
 assert.notEqual((await observe('undo')).hash,combined.hash)
 await click('Redo (⇧⌘Z)')
 assert.equal((await observe('redo')).hash,combined.hash)
 await click('Apply blend')
 const committed=await observe('applied')
 assert.equal(committed.hash,combined.hash)
 assert.equal(committed.steps.length,2)
 await pick('nose')
 await click('Use previous sources')
 await role('combobox','Source face 1').selectOption('ue:Orlando')
 await drag('nose',0,-37,4)
 const step=await observe('first drag')
 assert.notEqual(step.hash,committed.hash)
 await drag('nose',0,-37,9)
 const repeat=await observe('second drag')
 assert.equal(repeat.steps.length,step.steps.length+1)
 assert.notEqual(repeat.hash,step.hash)
 await click('Undo (⌘Z)')
 assert.equal((await observe('back')).hash,step.hash)
 await drag('nose',0,-37,2)
 const again=await observe('fewer events')
 assert.equal(again.hash,repeat.hash)
 await p.locator('.fields').first().screenshot({path:dir+'inspector.png'})
 await p.locator('.canvas-host canvas').screenshot({path:dir+'preview.jpg',quality:92})
 await click('Save project (⌘S)')
 await p.goto(root+'?qa=1&tab=Face&tool=Blend&focus=head&motion=off');await ready()
 const restored=await observe('project')
 assert.equal(restored.hash,repeat.hash)
 assert.deepEqual(restored.steps,repeat.steps)
 await click('Remove face edit 3')
 assert.notEqual((await observe('removed third step')).hash,restored.hash)
 await click('Undo (⌘Z)')
 assert.equal((await observe('restored step')).hash,restored.hash)
 assert.deepEqual(report.errors,[])
 report.global={before:baseline.hash,after:combined.hash}
}finally{
 await writeFile(dir+'report.json',JSON.stringify(report,null,2));await browser.close()
}
