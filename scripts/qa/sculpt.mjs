import assert from 'node:assert/strict'
import {chromium} from 'playwright-core'
import {mkdir,writeFile} from 'node:fs/promises'
const port=process.env.PORT||5848,root='http://127.0.0.1:'+port+'/'
const out='output/qa/sculpt-'+port+'/'
await mkdir(out,{recursive:true})
const browser=await chromium.launch({channel:'chrome'})
const p=await browser.newPage({viewport:{width:1560,height:1000},reducedMotion:'reduce'})
p.setDefaultTimeout(14000)
const result={records:[],errors:[]}
p.on('pageerror',e=>{console.error(e);result.errors.push(e.message)})
p.on('console',m=>{if(m.type()==='error')result.errors.push(m.text())})
const ready=()=>p.waitForFunction(()=>window.forma&&!forma.loading&&document.documentElement.dataset.ready==='true',null,{timeout:50000})
const click=async name=>{await p.getByRole('button',{name,exact:true}).click();await ready()}
const toggle=async name=>{await p.locator('label.toggle').filter({hasText:name}).click();await ready()}
const edit=async (name,value)=>{
 const f=p.getByRole('spinbutton',{name:name+' value',exact:true});await f.fill(String(value));await f.press('Enter')
 await ready()
}
const observe=async label=>{
 const {hash,...info}=await p.evaluate(async()=>{
   const x=forma,h=x.s.head
   const hash=await crypto.subtle.digest('SHA-256',x.model.head.anchor)
   return {hash:Array.from(new Uint8Array(hash)),records:Object.keys(h.strokes||{}),selected:x.marker,direct:x.body.head.direct,sub:x.sub,
      point:[...x.model.positions.subarray(3*17088,3*17089)],undo:x.undo.length,marks:x.body.head.markers(h).length,hasPin:h.pins.length,sym:h.symmetry,
      webgl:x.stage.renderer.getContext().getError()}
 })
 assert.equal(info.webgl,0)
 const record={label,hash:Buffer.from(hash).toString('hex'),...info}
 result.records.push(record)
 console.log(label,info.selected,info.marks,info.records,record.hash.slice(-6))
 return record
}
const drag=async (id,x,y)=>{
 const b=await p.locator('[data-mark="'+id+'"]').boundingBox()
 assert(b&&b.height>0)
 const ax=b.x+b.width/2,ay=b.y+b.height/2
 await p.mouse.move(ax,ay);await p.mouse.down()
 await p.mouse.move(ax+x,ay+y,{steps:5});await p.mouse.up();await ready()
}
try{
 await p.goto(root+'?preset=ue:Ada&qa=1&motion=off&tab=Face&tool=Sculpt&focus=head')
 await ready()
 const base=await observe('base')
 assert(base.direct)
 assert.equal(base.selected,'landmark_68')
 await drag(base.selected,0,-12)
 const first=await observe('nose')
 assert.notEqual(first.hash,base.hash)
 assert.equal(first.undo,1)
 await edit('Depth',4.35)
 const second=await observe('second edit')
 assert.notEqual(first.hash,second.hash)
 await click('Undo (⌘Z)')
 assert.equal((await observe('undo')).hash,first.hash)
 await click('Redo (⇧⌘Z)')
 assert.equal((await observe('redo')).hash,second.hash)
 await toggle('Symmetry')
 assert.equal((await observe('asymmetric')).hash,second.hash)
 await edit('Horizontal',3)
 const third=await observe('third edit')
 assert.notEqual(third.hash,second.hash)
 await toggle('Symmetry')
 await toggle('Stabilize neighbours')
 await edit('Smoothing',.041)
 assert.equal((await observe('symmetric')).hash,third.hash)
 await click('Pin point')
 assert.equal((await observe('pin')).hash,third.hash)
 await p.getByRole('combobox',{name:'Landmark'}).selectOption('landmark_69')
 await edit('Depth',-3)
 const fourth=await observe('pinned neighbour')
 assert.notEqual(fourth.hash,third.hash)
 await click('Unpin all points')
 await click('Reset selection')
 assert.equal((await observe('reset neighbour')).hash,third.hash)
 await click('Remove')
 const removed=await observe('removed')
 assert.equal(removed.hash,third.hash)
 assert.equal(removed.marks,78)
 await p.screenshot({path:out+'sculpt.jpg',quality:92})
 await click('Save project (⌘S)')
 await p.goto(root+'?qa=1&tab=Face&tool=Sculpt&focus=head&motion=off');await ready()
 const reopen=await observe('reopen')
 assert.equal(reopen.hash,third.hash)
 assert.equal(reopen.marks,78)
 await click('Restore')
 assert.equal((await observe('restored')).hash,base.hash)
 assert.deepEqual(result.errors,[])
} catch(e){
 console.error(result.errors)
 await p.screenshot({path:out+'failed.jpg',quality:85});throw e
} finally{
 await writeFile(out+'checks.json',JSON.stringify(result,null,2))
 await browser.close()
}
