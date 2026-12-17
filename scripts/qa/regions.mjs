import assert from 'node:assert/strict'
import {chromium} from 'playwright-core'
import {mkdir,writeFile} from 'node:fs/promises'
const port=process.env.PORT||5848,root='http://127.0.0.1:'+port+'/'
const out='output/qa/regions-'+port+'/'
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
   return {hash:Array.from(new Uint8Array(hash)),records:Object.keys(h.regionEdits||{}),blends:Object.keys(h.blend||{}),selected:x.marker,direct:x.body.head.direct,sub:x.sub,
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
async function handle(key,dx,dy,t=.5){
 const target=p.locator('[data-handle="'+key+'"]').first()
 const a=await target.evaluate((p,t)=>{
    const path=p.tagName==='path',b=p.getBoundingClientRect()
    if(!path)return [b.x+b.width/2,b.y+b.height/2]
    const x=p.getPointAtLength(p.getTotalLength()*t).matrixTransform(p.getScreenCTM())
    return [x.x,x.y]
 },t)
 const [x,y]=a
 await p.mouse.move(x,y)
 const which=await p.evaluate(([x,y])=>document.elementFromPoint(x,y).dataset.handle,a)
 assert.equal(which,key)
 await p.mouse.down();await p.mouse.move(x+dx,y+dy,{steps:8});await p.mouse.up()
 await ready()
}
const pick=async id=>{await p.getByRole('combobox',{name:'Region'}).selectOption(id);await ready()}
const mode=async name=>{await p.getByRole('group',{name:'Manipulator mode'}).getByRole('button',{name,exact:true}).click();await ready()}
const read=async name=>p.getByRole('spinbutton',{name:name+' value',exact:true}).evaluate(x=>[+x.min,+x.value,+x.max])
const view=async name=>p.screenshot({path:out+name+'.jpg',quality:91})
try{
 await p.goto(root+'?preset=ue:Orlando&qa=1&motion=off&tab=Face&tool=Transform&focus=head')
 await ready()
 const base=await observe('base')
 assert(base.direct);assert.equal(base.selected,'nose')
 const [a,b]=await read('Depth')
 assert(Math.abs(a+3.9565)<.001)
 assert(Math.abs(a-b)<.005)
 await view('fitted')
 await pick('eye_L')
 await edit('Vertical',1.2)
 const first=await observe('above')
 assert.notEqual(first.hash,base.hash)
 assert.equal(first.records.length,2)
 await toggle('Symmetry')
 assert.equal((await observe('symmetry off')).hash,first.hash)
 await mode('Move')
 await view('move')
 await handle('a0',22,0,.72)
 const second=await observe('horizontal')
 assert.notEqual(first.hash,second.hash)
 await handle('p2',-8,-11)
 const plane=await observe('plane')
 assert.notEqual(plane.hash,second.hash)
 await mode('Rotate')
 await view('rotation')
 await handle('r2',14,10,.36)
 const third=await observe('rotate')
 assert.notEqual(plane.hash,third.hash)
 await mode('Scale')
 await view('scale')
 await handle('scale',12,-9)
 const fourth=await observe('scale')
 assert.notEqual(fourth.hash,third.hash)
 await click('Undo (⌘Z)')
 assert.equal((await observe('undo')).hash,third.hash)
 await click('Redo (⇧⌘Z)')
 assert.equal((await observe('redo')).hash,fourth.hash)
 await toggle('Symmetry')
 await click('Reset selection')
 assert.equal((await observe('reset')).hash,base.hash)
 await mode('Screen')
 await pick('nose')
 await drag('nose',0,39)
 const moved=await observe('screen')
 assert.notEqual(moved.hash,base.hash)
 await click('Reset selection')
 await click('Blend')
 await pick('global')
 await click('Use three presets')
 assert.equal((await observe('zero blend')).hash,base.hash)
 const weights=p.getByRole('spinbutton',{name:'Influence value'})
 for(const [i,v] of [.45,.2,.23].entries()){
   await weights.nth(i).fill(String(v));await weights.nth(i).press('Enter')
 }
 const combined=await observe('combined')
 assert.notEqual(combined.hash,base.hash)
 await view('global')
 await click('Proportions')
 const rigid=await observe('rigid')
 assert.notEqual(combined.hash,rigid.hash)
 await p.getByRole('group',{name:'Head blend mode'}).getByRole('button',{name:'Features'}).click()
 const detail=await observe('features')
 assert.notEqual(detail.hash,rigid.hash)
 await click('Both')
 assert.equal((await observe('both')).hash,combined.hash)
 await pick('nose')
 await click('Add source')
 const local=await observe('regional')
 assert.notEqual(local.hash,combined.hash)
 await click('Sculpt')
 await edit('Depth',4.2)
 const sculpt=await observe('sculpted')
 assert.notEqual(sculpt.hash,local.hash)
 await click('Save project (⌘S)')
 await p.goto(root+'?qa=1&tab=Face&tool=Shape&focus=head&motion=off');await ready()
 const restored=await observe('restored')
 assert.equal(restored.hash,sculpt.hash)
 await click('Transform')
 const final=await observe('back to transform')
 assert.equal(final.hash,sculpt.hash)
 assert.deepEqual(result.errors,[])
} catch(e){
 console.error(result.errors)
 await p.screenshot({path:out+'failed.jpg',quality:90});throw e
} finally{
 await writeFile(out+'checks.json',JSON.stringify(result,null,2))
 await browser.close()
}
