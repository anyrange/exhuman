// Exercise real pointer input on an isolated editor and verify world-space
// constraints independently of the SVG projection.
import {resolveAsset} from '../../services/epic-paths.mjs'
import {chromium} from 'playwright-core'
import {mkdir} from 'node:fs/promises'
import assert from 'node:assert/strict'
const out='output/playwright/pose-gizmo/'
await mkdir(out,{recursive:true})
const browser=await chromium.launch({channel:'chrome'})
const page=await browser.newPage({viewport:{width:1440,height:900},reducedMotion:'reduce'})
page.setDefaultTimeout(9000)
const errors=[]
page.on('pageerror',e=>{console.error(e);errors.push(e.message)})
const loc=s=>page.locator(s)
const shot=name=>page.screenshot({path:out+'reference-'+name+'.png'})
const tab=name=>loc('.mode[aria-label='+name+']').click()
const view=name=>loc('.ref-tabs [data-id='+name+']').click()
const cell=name=>loc('.ref-model[data-angle='+name+']')
const ready=()=>page.waitForFunction(()=>window.forma?.model&&!forma.loading)
const refs=()=>page.evaluate(()=>forma.s.attachments)
const state=joint=>page.evaluate(joint=>{
 const {body,model,s,undo,pending}=forma
 const i=body.jointNames.indexOf(joint)
 const p=body.parents[i]
 const xyz=[...model.joints.slice(3*i,3*i+3)]
 const length=Math.hypot(...xyz.map((v,k)=>v-model.joints[3*p+k]))
 return {xyz,length,translations:s.translations,undo:undo.length,pending:!!pending,angles:s.angles}
},joint)
const pos=async(angle,joint)=>{
 const el=cell(angle).locator('.joint[data-joint="'+joint+'"]')
 const box=await el.boundingBox()
 return [box.x+box.width/2,box.y+box.height/2]
}
const move=async([x,y],dx,dy,cancel=false)=>{
 await page.mouse.move(x,y);await page.mouse.down()
 await page.mouse.move(x+dx,y+dy,{steps:4})
 if(cancel)await page.keyboard.press('Escape')
 await page.mouse.up()
}
const close=(a,b,t=.25)=>assert(Math.abs(a-b)<t,a+' expected '+b)
const photo=angle=>cell(angle).locator('img').boundingBox()
async function dragJoint(angle,joint,dx,dy,normal){
 const from=await pos(angle,joint),before=await state(joint),image=await photo(angle)
 await move(from,dx,dy)
 const after=await state(joint),to=await pos(angle,joint)
 assert.equal(await page.evaluate(()=>forma.joint),joint)
 assert.equal(after.undo,before.undo+1);assert(!after.pending)
 const d=after.xyz.map((v,i)=>v-before.xyz[i])
 close(d.reduce((s,n,i)=>s+n*normal[i],0),0,.000002)
 // A fixed-length upper arm follows an arc in the view plane.
 close(after.length,before.length,.000002)
 assert.deepEqual(after.translations,{})
 assert((to[0]-from[0])*dx+(to[1]-from[1])*dy>0)
 assert.deepEqual(await photo(angle),image)
 console.log(angle,joint,'world delta',d.map(n=>n.toFixed(5)).join(', '))
}
async function handle(angle,key,dx,dy){
 const start=await cell(angle).locator('.axis-target[data-pose-handle='+key+']').evaluate(node=>{
  const {left,top}=node.ownerSVGElement.getBoundingClientRect(),len=node.getTotalLength()
  for(let i=85;i>0;i--){
   const a=node.getPointAtLength(len*i/100),x=a.x+left,y=a.y+top
   if(document.elementFromPoint(x,y)?.dataset.poseHandle!==node.dataset.poseHandle)continue
   const b=node.getPointAtLength(len*(i+1)/100)
   return [x,y,Math.atan2(b.y-a.y,b.x-a.x)]
  }
 })
 assert(start,key+' unreachable')
 await move(start,dx??20*Math.cos(start[2]),dy??20*Math.sin(start[2]))
}
try{
 await page.goto((process.env.HUMANOIT_URL||'http://127.0.0.1:5848/')+'?qa=1&tab=Pose&preset=asian&motion=off')
 await ready()
 await loc('.ref-toggle').click()
 const angles=['Front','Side','Back'],elbow='lowerarm_l'
 for(const angle of angles){
  const chooser=page.waitForEvent('filechooser')
  await loc('.ref-image[data-angle='+angle+'] .ref-add').click()
  await (await chooser).setFiles(resolveAsset('public/thumbs/epic-asian.jpg'))
  await page.waitForFunction(a=>document.querySelector('.ref-model[data-angle='+a+'] img').naturalWidth,angle)
 }
 const original=await refs()
 await loc('.ref-blend input').click()
 await dragJoint('Front',elbow,15,-8,[0,0,1])
 assert.equal(await loc('.ref-model .joint.selected').count(),3)
 await shot('grid')
 await page.keyboard.press('g')
 await dragJoint('Side',elbow,-19,6,[1,0,0])
 assert.equal(await cell('Side').locator('.axis-target').count(),2)
 await shot('grid-side')
 await dragJoint('Back',elbow,11,4,[0,0,1])
 await view('Side')
 await dragJoint('Side',elbow,-21,15,[1,0,0])
 const a=await state(elbow)
 await handle('Side','move0',19,14)
 const b=await state(elbow)
 close(a.xyz[0],b.xyz[0],1e-6);close(a.length,b.length,1e-6);assert(b.xyz[2]<a.xyz[2])
 await page.keyboard.press('Control+z');await ready()
 assert.deepEqual(await state(elbow),a)
 await move(await pos('Side',elbow),10,20,true)
 assert.deepEqual(await state(elbow),a)
 await page.keyboard.press('r')
 assert.equal(await loc('.ref-model .bone.selected').count(),1)
 assert.equal(await loc('.ref-model .twist-ring').count(),1)
 const wrist=await state('hand_l')
 await handle('Side','twist')
 assert.notDeepEqual((await state(elbow)).angles[elbow],a.angles[elbow])
 const rolled=await state('hand_l')
 for(const i of [0,1,2])close(rolled.xyz[i],wrist.xyz[i],1e-6)
 await shot('side')
 await page.keyboard.press('Escape')
 assert.equal(await page.evaluate(()=>forma.joint),null)
 assert.equal(await loc('.ref-single').count(),1)
 await view('Front')
 await dragJoint('Front','head',12,-4,[0,0,1])
 assert.deepEqual(await refs(),original)
 await loc('[aria-label="Match front camera"]').click()
 assert.equal(await loc('.ref-rig.editable:visible').count(),0)
 await loc('.ref-camera [data-id=Perspective]').click()
 for(const [key,value] of [['yaw',24],['pitch',12],['roll',-9]]){
  const input=page.getByLabel('Camera '+key+' value',{exact:true})
  await input.fill(String(value));await input.press('Enter')
 }
 await loc('.ref-camera .primary').click()
 const yaw=24*Math.PI/180,pitch=12*Math.PI/180
 const normal=[Math.sin(yaw)*Math.cos(pitch),Math.sin(pitch),Math.cos(yaw)*Math.cos(pitch)]
 await dragJoint('Front',elbow,18,-12,normal)
 const calibrated=await refs()
 await view('All')
 const sizes=()=>Promise.all(angles.map(async angle=>(await photo(angle)).height))
 const full=await sizes()
 for(const name of ['Face','Eyes','Hands','Feet']){
  await tab(name)
  assert.equal(await loc('.ref-model:visible').count(),3)
  const height=await sizes()
  for(const [i,angle] of angles.entries()){
   assert(height[i]>full[i]*1.6,name+' '+angle+' not zoomed')
   const extent=await cell(angle).evaluate((cell,name)=>{
    const {stage,body,dom}=forma
    const {camera}=dom.references.surface(cell)
    const landmarks={Face:['head'],Eyes:[4009,3896,938,825],Hands:['hand_l'],Feet:['foot_l','foot_r']}
    return Math.max(...landmarks[name].map(id=>{
     const joint=typeof id==='string'
     const buffer=joint?stage.model.joints:stage.model.positions
     const point=camera.position.clone().fromArray(buffer,3*(joint?body.jointNames.indexOf(id):id))
     point.add(stage.figure.group.position).project(camera)
     return Math.max(Math.abs(point.x),Math.abs(point.y))
    }))
   },name)
   assert(extent<1,name+' landmarks outside '+angle+' view: '+extent)
   const top=await photo(angle),bottom=await loc('.ref-image[data-angle='+angle+'] img').boundingBox()
   close(top.x,bottom.x);close(top.height,bottom.height)
  }
  assert.deepEqual(await refs(),calibrated)
  await shot(name)
 }
 await tab('Pose')
 await loc('.ref-toggle').click()
 assert(await loc('.canvas-host .joint.selected').isVisible())
 assert.deepEqual(errors,[])
 console.log('Linked reference poses and framing passed')
} catch(e){await shot('failed');throw e}finally{await browser.close()}
