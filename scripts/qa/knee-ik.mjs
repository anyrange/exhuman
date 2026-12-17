import {chromium} from 'playwright-core'
import assert from 'node:assert/strict'
import {mkdir} from 'node:fs/promises'

const out='output/playwright/pose-gizmo/'
await mkdir(out,{recursive:true})
const browser=await chromium.launch({channel:'chrome'})
try{
 const page=await browser.newPage({viewport:{width:1500,height:980},reducedMotion:'reduce'})
 const errors=[]
 page.on('pageerror',e=>errors.push(e.message))
 const ready=()=>page.waitForFunction(()=>window.forma&&!forma.loading&&document.documentElement.dataset.ready==='true')
 await page.goto((process.env.HUMANOIT_URL||'http://127.0.0.1:5848/')+'?qa=1&preset=asian&pose=asianFitted&tab=Pose')
 await ready()
 if(process.env.REF_PROJECT){
   const chooser=page.waitForEvent('filechooser')
   await page.getByRole('button',{name:'Import',exact:true}).click()
   await (await chooser).setFiles(process.env.REF_PROJECT)
   await page.waitForFunction(()=>forma.s.attachments.referenceSide&&!forma.loading)
 }
 const state=()=>page.evaluate(()=>{
   const {model,body,s}=forma
   const p=['thigh_r','calf_r','foot_r','calf_l'].map(n=>{
     const i=body.jointNames.indexOf(n)*3
     return Array.from(model.joints.slice(i,i+3))
   })
   const dist=(a,b)=>Math.hypot(...a.map((v,i)=>v-b[i]))
   return {p,lengths:[dist(p[0],p[1]),dist(p[1],p[2])],pose:s.pose,angles:s.angles,translations:s.translations,ground:s.poseGround}
 })
 const anatomy=()=>page.evaluate(()=>{
   const {s,model}=forma
   const {targets,detail,digits,prior,layers,sourceRaw,head,scale,measurements,custom,blend,ranges,bodyDelta}=s
   return {targets,detail,digits,prior,layers,sourceRaw,head,scale,measurements,custom,blend,ranges,bodyDelta,
     neutralJoints:Array.from(model.restJoints),measurementsInFit:Array.from(model.values)}
 })
 const identity=await anatomy()
 const before=await state()
 assert.equal(before.pose,'asianFitted')
 const mirror=page.getByRole('checkbox',{name:'Mirror edits',exact:true})
 assert(await mirror.isChecked())
 if(!process.env.REF_PROJECT){
   // Start on an unselected dot. Only the release should do the full
   // outfit update, even when input events outnumber animation frames.
   const dot=page.locator('.canvas-host .joint[data-joint=calf_r]')
   const center=async()=>{
     const b=await dot.boundingBox()
     return [b.x+b.width/2,b.y+b.height/2]
   }
   const [x,y]=await center()
   await page.evaluate(()=>{
     const counters=window.poseQA={live:0,full:0}
     forma.stage.onUpdate.add((m,look)=>{counters[look.bodyEditing?'live':'full']++})
   })
   await page.keyboard.down('Shift')
   await page.mouse.move(x,y);await page.mouse.down()
   await page.mouse.move(x,y-58,{steps:9})
   await page.waitForFunction(()=>poseQA.live>0)
   assert.equal(await page.locator('.canvas-host .axis-target').count(),0)
   const single=await state()
   assert.deepEqual(single.p[3],before.p[3])
   assert(single.p[1][2]>before.p[1][2]+.1)
   assert.equal(await page.evaluate(()=>poseQA.full),0)
   await page.keyboard.press('Escape');await page.mouse.up();await page.keyboard.up('Shift')
   assert.deepEqual(await state(),before)
   assert.equal(await page.evaluate(()=>forma.undo.length),0)
   await page.keyboard.press('Escape')
   await page.mouse.move(x,y);await page.mouse.down()
   await page.mouse.move(x,y-70,{steps:12});await page.mouse.up()
   const lifted=await state(),[px,py]=await center()
   assert.equal(await page.locator('.canvas-host .axis-target').count(),0)
   assert(Math.abs(px-x)<2&&Math.abs(py-y+70)<2)
   assert(Math.abs(lifted.p[0][1]-before.p[0][1])<1e-6)
   assert(lifted.p[1][1]>before.p[1][1]+.1&&lifted.p[2][1]>before.p[2][1]+.1)
   assert(Math.abs(lifted.p[3][1]-lifted.p[1][1])<1e-6)
   assert.deepEqual(await anatomy(),identity)
   assert.equal(await page.evaluate(()=>forma.undo.length),1)
   console.log('First drag, single-side override, cancel and mirrored knee lift passed',await page.evaluate(()=>poseQA))
   await page.keyboard.press('Control+z');await ready()
   assert.deepEqual(await state(),before)
 }
 const cell=page.locator('.ref-model[data-angle=Side]')
 await page.locator('.ref-toggle').click()
 await page.locator('.ref-tabs [data-id=Side]').click()
 if(process.env.REF_PROJECT)await page.locator('.ref-blend button').first().click()
 await page.evaluate(()=>forma.selectJoint('calf_r'))
 await page.keyboard.press('g')
 const knee=cell.locator('.joint.selected')
 const button=cell.locator('.pose-mirror')
 assert.equal(await button.getAttribute('aria-pressed'),'true')
 const box=await knee.boundingBox(),x=box.x+box.width/2,y=box.y+box.height/2
 await page.mouse.move(x,y);await page.mouse.down()
 await page.mouse.move(x-35,y-6,{steps:4});await page.mouse.up()
 const pair=await state()
 assert(pair.angles.thigh_l&&pair.angles.thigh_r)
 assert(Math.abs(pair.p[1][2]-pair.p[3][2])<.00001)
 assert(Math.abs(pair.p[1][0]+pair.p[3][0])<.00001)
 assert.deepEqual(await anatomy(),identity)
 await page.locator('[aria-label^="Undo ("]').click();await ready()
 await button.click()
 assert(!await mirror.isChecked())
 await page.mouse.move(x,y);await page.mouse.down()
 for(let i=1;i<=8;i++){
   await page.mouse.move(x-6*i,y-i)
   const current=await state()
   for(let j=0;j<2;j++)assert(Math.abs(current.lengths[j]-before.lengths[j])<1e-6)
 }
 await page.mouse.up()
 const after=await state()
 assert.deepEqual(await anatomy(),identity)
 assert.deepEqual(after.p[3],before.p[3])
 console.log('Lengths in metres',before.lengths,after.lengths,'forward',after.p[1][2]-before.p[1][2])
 assert.deepEqual(after.translations,{})
 assert(after.angles.thigh_r&&after.angles.calf_r&&after.angles.foot_r)
 assert(after.p[1][2]-before.p[1][2]>.05)
 assert(Math.abs(after.p[1][0]-before.p[1][0])<.00001)
 await page.getByText('Show skeleton',{exact:true}).click()
 await page.screenshot({path:out+'knee-side.png',clip:{x:x-245,y:y-172,width:440,height:360}})
 await page.locator('[aria-label^="Undo ("]').click();await ready()
 assert.deepEqual(await state(),before)
 await page.keyboard.press('Control+Shift+z');await ready()
 assert.deepEqual(await state(),after)
 // Keep QA saves in the isolated browser profile, outside the Projects folder.
 await page.evaluate(()=>forma.save(true));await ready();await page.reload();await ready()
 assert.deepEqual(await state(),after)
 assert.deepEqual(await anatomy(),identity)
 assert.deepEqual(errors,[])
 console.log('Knee drag, lengths, undo/redo and explicit save passed')
}finally{await browser.close()}
