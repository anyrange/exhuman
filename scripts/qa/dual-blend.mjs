import {chromium} from 'playwright-core'
import {mkdir,writeFile} from 'node:fs/promises'
import assert from 'node:assert/strict'
const port=process.env.PORT||5848,dir='output/qa/dual-'+port+'/',root='http://127.0.0.1:'+port+'/'
await mkdir(dir,{recursive:true})
const browser=await chromium.launch({channel:'chrome'})
const report={port,errors:[],timeline:[]}
const p=await browser.newPage({viewport:{width:1560,height:1000},reducedMotion:'reduce',acceptDownloads:true})
p.setDefaultTimeout(15000)
p.on('pageerror',e=>{report.errors.push(e.message);console.log('PAGE',e.message.slice(0,170))})
p.on('console',m=>{if(m.type()==='error'){report.errors.push(m.text());console.log(m.text().slice(0,170))}})
const ready=()=>p.waitForFunction(()=>window.forma&&!forma.loading&&document.documentElement.dataset.ready==='true',null,{timeout:50000})
const role=(role,name)=>p.getByRole(role,{name,exact:true})
const click=async name=>{await role('button',name).click();await ready()}
const observe=async label=>{
 const data=await p.evaluate(async()=>{
  const c=forma,h=c.s.head,m=c.model
  const hash=async x=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',x))).map(v=>v.toString(16).padStart(2,'0')).join('')
  return {coupled:m.head.coupled,full:await hash(m.restPositions),eyes:await hash(m.head.eyeLeft),face:await hash(m.head.anchor),body:await hash(m.restPositions.slice(24049*3)),raw:await hash(m.raw),
    head:h.appliedBlends?.map(x=>({id:x.pair,blend:x.blend}))||[],bodyOps:c.s.layers.map(op=>({region:op.region,id:op.pair,sealed:op.sealed,keys:op.sources})),
    targets:c.s.targets,tab:c.tab,sub:c.sub,undo:c.undo.length,gl:c.stage.renderer.getContext().getError()}
 })
 console.log(label,data.head.length,data.bodyOps.length,data.face.slice(-7),data.body.slice(-7),Object.keys(data.targets).length)
 assert.equal(data.gl,0);assert.equal(data.coupled,true)
 report.timeline.push({label,...data})
 return data
}
const go=async tab=>{await p.goto(root+'?qa=1&motion=off&preset=ue:Ada&tab='+tab+'&tool=Blend');await ready()}
const eq=(x,y)=>{
 assert.equal(x.full,y.full);assert.equal(x.eyes,y.eyes);assert.equal(x.face,y.face);assert.equal(x.body,y.body);assert.equal(x.raw,y.raw);assert.deepEqual(x.targets,y.targets)
}
const linked=x=>{
 const h=x.head.at(-1),b=x.bodyOps.at(-1)
 assert.ok(h?.id&&b?.id&&b.sealed)
 assert.equal(h.id,b.id)
 assert.deepEqual(h.blend.global.map(i=>[i.preset,i.weight]),b.keys.map(i=>[i.key,i.weight]))
 assert.equal(Object.keys(x.targets).length,0)
}
const drag=async(node,amount,back=false)=>{
 const box=await node.boundingBox(),x=box.x+box.width*.5,y=box.y+box.height*.5
 await p.keyboard.down('Shift');await p.keyboard.down('Control')
 await p.mouse.move(x,y);await p.mouse.down()
 await p.mouse.move(x,y-amount,{steps:6})
 if(back)await p.mouse.move(x,y,{steps:6})
 await p.mouse.up()
 await p.keyboard.up('Control');await p.keyboard.up('Shift');await ready()
}
try{
 await go('Face')
 const initial=await observe('baseline')
 await drag(p.locator('[data-mark="nose"]'),36)
 const multi=await observe('ctrl shift')
 linked(multi)
 assert.equal(multi.undo,initial.undo+1)
 assert.notEqual(multi.body,initial.body);assert.notEqual(multi.face,initial.face)
 await click('Undo (⌘Z)')
 eq(initial,await observe('undo both'))
 await click('Redo (⇧⌘Z)')
 eq(multi,await observe('redo both'))
 await click('Remove face edit 1')
 eq(initial,await observe('remove pair'))
 await drag(p.locator('[data-mark="nose"]'),39,true)
 const zero=await observe('zero return')
 eq(zero,initial)
 await go('Body')
 await click('Start blend')
 const weight=p.locator('.track[aria-label="Weight 1"]')
 await weight.click();await p.keyboard.insertText('55');await p.keyboard.press('Enter');await ready()
 const preview=await observe('body preview')
 await click('Blend head and body')
 const result=await observe('body commit')
 linked(result);assert.equal(result.body,preview.body);assert.notEqual(result.face,preview.face)
 await click('Undo (⌘Z)');eq(preview,await observe('undo preview'))
 await click('Redo (⇧⌘Z)');eq(result,await observe('redo preview'))
 await click('Save project (⌘S)')
 await p.goto(root+'?qa=1&tab=Body&tool=Blend&motion=off');await ready()
 const reopened=await observe('reopen')
 linked(reopened);eq(result,reopened)
 await click('Remove blend 1')
 eq(initial,await observe('remove by body'))
 await go('Face')
 await role('combobox','Region').selectOption('global')
 await click('Use three presets')
 const influence=role('spinbutton','Influence value').first()
 await influence.fill('.52');await influence.press('Enter');await ready()
 const f=await observe('face preview')
 await click('Blend head and body')
 const j=await observe('face commit')
 linked(j);assert.equal(f.face,j.face);assert.notEqual(f.body,j.body)
 await p.locator('.fields').first().screenshot({path:dir+'applied.png'})
 // Slow network to exercise release before first-time source loading.
 let cold=false
 await p.route('**/presets/Grace.bin',async route=>{
   await new Promise(ok=>setTimeout(ok,650))
   await route.continue()
 })
 await go('Body')
 const bodyStart=await observe('open body')
 const gesture=async(name,{shift=false,steps=4,cancel=false,amount=43,wait=false}={})=>{
   const node=p.locator('[data-body-region="'+name+'"]')
   const box=await node.boundingBox()
   assert.ok(box,name+' is off screen')
   const x=box.x+box.width/2,y=box.y+box.height/2
   await p.mouse.move(x,y)
   if(shift)await p.keyboard.down('Shift')
   await p.mouse.down()
   await p.mouse.move(x,y-amount,{steps})
   if(wait)await ready()
   if(cancel)await p.keyboard.press('Escape')
   await p.mouse.up()
   if(shift)await p.keyboard.up('Shift')
   if(await p.evaluate(()=>forma.loading))cold=true
   await ready()
   assert(await p.evaluate(()=>!forma.pending&&forma.stage.orbit.enabled))
 }
 await gesture('bicep_l',{steps:1})
 const arm=await observe('first drag')
 assert(cold);assert.equal(arm.bodyOps.length,1);assert.equal(arm.bodyOps[0].region,'bicep_l')
 assert.equal(arm.undo,bodyStart.undo+1);assert.notEqual(arm.body,bodyStart.body);assert.equal(arm.face,bodyStart.face)
 await gesture('thigh_l',{cancel:true,wait:true})
 const cancel=await observe('cancel second')
 eq(arm,cancel);assert.equal(arm.undo,cancel.undo)
 await gesture('thigh_l')
 const leg=await observe('second drag')
 assert.equal(leg.bodyOps.length,2);assert.equal(leg.bodyOps[0].region,'bicep_l')
 assert(leg.bodyOps[0].sealed);assert(!leg.bodyOps[1].sealed)
 assert.equal(leg.bodyOps[1].region,'thigh_l');assert.notEqual(arm.body,leg.body)
 await click('Undo (⌘Z)');eq(arm,await observe('undo leg'))
 await click('Redo (⇧⌘Z)');eq(leg,await observe('redo leg'))
 await gesture('knee_l',{shift:true})
 const all=await observe('shift whole body')
 assert.equal(all.bodyOps.length,3);assert.equal(all.bodyOps.at(-1).region,'Whole')
 assert.equal(all.face,arm.face)
 await click('Cancel blend');eq(leg,await observe('cancel whole preview'))
 await drag(p.locator('[data-body-region="forearm_l"]'),45)
 const fromBody=await observe('both from body')
 linked(fromBody);assert.equal(fromBody.bodyOps.length,3);assert.notEqual(fromBody.face,leg.face)
 await click('Undo (⌘Z)');eq(leg,await observe('undo paired from body'))
 await click('Redo (⇧⌘Z)');eq(fromBody,await observe('redo paired from body'))
 await click('Save project (⌘S)')
 await p.goto(root+'?qa=1&tab=Body&tool=Blend&motion=off');await ready()
 eq(fromBody,await observe('reopen three operations'))
 await go('Face')
 const faceStart=await observe('open face')
 const nose=p.locator('[data-mark="nose"]'),box=await nose.boundingBox(),x=box.x+box.width/2,y=box.y+box.height/2
 for(const cancel of [true,false]){
   await p.mouse.move(x,y);await p.mouse.down();await p.mouse.move(x,y-45,{steps:4})
   if(cancel)await p.keyboard.press('Escape')
   await p.mouse.up();await ready()
   const current=await observe(cancel?'cancel face':'first face drag')
   if(cancel){eq(current,faceStart);assert.equal(current.undo,faceStart.undo)}
   else{assert.notEqual(current.face,faceStart.face);assert.equal(current.body,faceStart.body)}
 }
 assert.deepEqual(report.errors,[])
} catch(e){
 console.log('visible',await p.evaluate(()=>[...document.querySelectorAll('.fields button,.toast')].map(b=>b.textContent).filter(Boolean).slice(0,22)))
 throw e
} finally{await writeFile(dir+'report.json',JSON.stringify(report,null,2));await browser.close()}
