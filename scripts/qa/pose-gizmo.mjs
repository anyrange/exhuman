import {saveSettings} from './settings-controls.mjs'
import {mkdir} from 'node:fs/promises'
import {chromium} from 'playwright-core'
import assert from 'node:assert/strict'
const url=process.env.HUMANOIT_URL||'http://127.0.0.1:5848/'
await mkdir('output/playwright/pose-gizmo',{recursive:true})
const browser=await chromium.launch({channel:'chrome'})
const page=await browser.newPage({viewport:{width:1440,height:900},reducedMotion:'reduce'})
const errors=[]
page.on('pageerror',e=>{console.log(e);errors.push(e.message)})
page.on('console',e=>{if(e.type()==='error')errors.push(e.text())})
page.setDefaultTimeout(6000)
const ready=()=>page.waitForFunction(()=>window.ultrahuman&&!ultrahuman.loading&&document.documentElement.dataset.ready==='true',null,{timeout:40000})
const loc=s=>page.locator(s)
const btn=label=>page.getByRole('button',{name:label,exact:true}).first().click()
const dot=name=>loc('.joint[data-joint="'+name+'"]')
const get=()=>page.evaluate(()=>{
  const {model,body,stage,joint,s,undo,pending,sub}=ultrahuman
  const i=body.jointNames.indexOf(s.engine==='epic'?'hand_l':'l_wrist')
  return {joint,angles:s.angles,translations:s.translations,sub,undo:undo.length,pending:!!pending,camera:stage.camera.position.toArray(),wrist:Array.from(model.joints.slice(i*3,i*3+3)),finite:model.positions.every(Number.isFinite),pose:s.pose}
})
const drag=async(key,dx,dy,cancel=false)=>{
 const pos=await page.evaluate(key=>{
   const node=document.querySelector('.axis-target[data-pose-handle="'+key+'"]')
   const {left,top}=node.ownerSVGElement.getBoundingClientRect()
   const len=node.getTotalLength()
   for(let i=85;i>2;i--){
     const a=node.getPointAtLength(i*.01*len),x=a.x+left,y=a.y+top
     if(document.elementFromPoint(x,y)?.dataset.poseHandle!==key)continue
     const b=node.getPointAtLength((i+1)*.01*len)
     return [x,y,Math.atan2(b.y-a.y,b.x-a.x)]
   }
 },key)
 assert(pos,'No visible '+key)
 const [x,y,a]=pos
 await page.mouse.move(x,y);await page.mouse.down()
 await page.mouse.move(x+(dx??Math.cos(a)*28),y+(dy??Math.sin(a)*28),{steps:5})
 if(cancel)await page.keyboard.press('Escape')
 await page.mouse.up()
}
const selectBone=async end=>{
 const link=loc('.canvas-host .bone-hit[data-bone="'+end+'"]')
 const [x,y]=await link.evaluate(node=>{
   const pt=node.getPointAtLength(node.getTotalLength()/2)
   const {left,top}=node.ownerSVGElement.getBoundingClientRect()
   return [left+pt.x,top+pt.y]
 })
 await page.mouse.click(x,y)
 assert.equal(await page.evaluate(()=>ultrahuman.boneEnd),end)
 assert.equal(await loc('.canvas-host .bone.selected').count(),1)
 assert.equal(await loc('.canvas-host .axis-target').count(),1)
 const box=await loc('.canvas-host [data-pose-handle="twist"]').boundingBox()
 assert(Math.hypot(box.x+box.width/2-x,box.y+box.height/2-y)<2)
}
const shot=n=>page.screenshot({path:'output/playwright/pose-gizmo/'+n+'.png'})
try{
for(const engine of ['epic','momentum']){
 await page.goto(url+'?qa=1&engine='+engine+'&preset=asian')
 await ready();await btn('Pose')
 await page.waitForFunction(()=>!ultrahuman.view.spin)
 const elbow=engine==='epic'?'lowerarm_l':'l_lowarm'
 const before=await get()
 await dot(elbow).click()
 assert.equal((await get()).joint,elbow)
 assert.equal(await loc('.axis-target').count(),0)
 const wrist=engine==='epic'?'hand_l':'l_wrist'
 await selectBone(wrist)
 assert.deepEqual(await get(),{...before,joint:elbow})
 await drag('twist',null,null,true)
 assert.deepEqual(await get(),{...before,joint:elbow})
 await drag('twist')
 const after=await get()
 assert.equal(after.sub,'Preview')
 assert(after.finite&&after.angles[elbow].some(n=>Math.abs(n)>1))
 assert.equal(after.undo,before.undo+1)
 assert(Math.hypot(...after.wrist.map((v,k)=>v-before.wrist[k]))<.000002)
 assert.deepEqual(after.camera,before.camera)
 await shot(engine+'-rotate')
 assert.equal(await loc('.pose-float').getByRole('button',{name:/^(Move|Rotate)$/}).count(),0)
 await page.keyboard.press('g')
 await drag('move0',21,0)
 const moved=await get()
 const shoulder=engine==='epic'?'upperarm_l':'l_uparm'
 assert(moved.angles[shoulder])
 assert.deepEqual(moved.translations,{})
 assert.notDeepEqual(moved.wrist,after.wrist)
 assert.equal(moved.undo,after.undo+1)
 assert.deepEqual(moved.camera,after.camera)
 await drag('move1',0,-20,true)
 assert.deepEqual(await get(),moved)
 await page.keyboard.press('Control+z');await ready()
 assert.deepEqual((await get()).angles,after.angles)
 await page.keyboard.press('Control+Shift+z');await ready()
 assert.deepEqual((await get()).angles,moved.angles)
 await btn('Skeleton')
 await shot(engine+'-moved')
 const picked=await get()
 assert.equal(picked.sub,'Skeleton')
 await page.keyboard.press('r')
 await drag('twist')
 assert.notDeepEqual((await get()).angles[elbow],picked.angles[elbow])
 const center=await dot(elbow).boundingBox()
 const cx=center.x+center.width/2,cy=center.y+center.height/2
 await page.mouse.move(cx,cy);await page.mouse.down();await page.mouse.move(cx+12,cy-12,{steps:4});await page.mouse.up()
 const translated=await get()
 assert.equal(await loc('.canvas-host .twist-ring').count(),0)
 assert.notDeepEqual(translated.angles[shoulder],moved.angles[shoulder])
 assert.deepEqual(translated.translations,{})
 await btn('Joint visibility')
 await page.locator('.settings-window').getByText('Show all joints in Rig view',{exact:true}).click()
 await saveSettings(page)
 console.log(engine,'joints',await loc('.overlay .joint').count())
 assert.equal(await loc('.overlay .joint').count(),engine==='epic'?342:127)
 await btn('Joint visibility')
 await page.locator('.settings-window').getByText('Show all joints in Rig view',{exact:true}).click()
 await saveSettings(page)
 if(engine==='epic'){
   await btn('Posture')
   // Projected collar and upper spine markers have overlapping hit areas.
   for(const name of ['clavicle_l','spine_05','clavicle_r','spine_04']){
     const rect=await dot(name).boundingBox()
     await page.mouse.click(rect.x+rect.width/2,rect.y+rect.height/2)
     assert.equal((await get()).joint,name)
   }
   await page.keyboard.press('r')
   await drag('twist')
   const state=await get()
   assert.equal(state.sub,'Posture')
   assert(state.angles.spine_04.some(n=>Math.abs(n)>1))
   await shot('posture')
   await page.keyboard.press('5')
   await drag('twist')
   assert.notDeepEqual((await get()).angles.spine_04,state.angles.spine_04)
   await page.keyboard.press('g')
   await drag('move2',-14,14)
   assert((await get()).angles.spine_03)
   await page.keyboard.press('Escape')
   assert.equal((await get()).joint,null)
   await page.getByText('Show skeleton',{exact:true}).click()
   assert.equal(await loc('.overlay .joint').count(),0)
   assert.equal(await loc('.pose-float:visible').count(),0)
   await page.getByText('Show skeleton',{exact:true}).click()
 }
 await btn('Preview')
 await btn('T-pose')
 assert.deepEqual((await get()).angles[elbow],translated.angles[elbow])
 await btn('Body')
 assert.equal(await loc('.overlay .joint').count(),0)
 assert.equal(await loc('.pose-float:visible').count(),0)
 await page.evaluate(()=>ultrahuman.save(true));await ready()
 const saved=await get()
 await page.goto(url+'?qa=1&tab=Pose')
 await ready()
 assert.deepEqual((await get()).translations,saved.translations)
 assert.deepEqual((await get()).angles,saved.angles)
 await btn('Clear pose offsets')
 assert.deepEqual((await get()).translations,{})
 assert.deepEqual((await get()).angles,{})
}
assert.deepEqual(errors,[])
console.log('OK')
}finally{console.log('errors',errors);await browser.close()}
