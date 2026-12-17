import {exportTextureSize} from './settings-controls.mjs'
import {chromium} from 'playwright-core'
import {readFile,writeFile,mkdir,copyFile} from 'node:fs/promises'
import {unzipSync} from 'fflate'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {chunks} from '../../src/rig/sparse.js'
import {poses} from '../../src/rig/morphs.js'
const preset=process.env.PRESET||'ue:Ada',port=process.env.PORT||5848,slug=preset.replace('ue:','').toLowerCase()
const out='output/qa/rig-'+port+'/'+slug+(process.env.MULTI?'-full':'')+'/'
const errors=[],warnings=[],result={preset,port,errors,warnings}
const url='http://127.0.0.1:'+port+'/?qa=1&preset='+preset+'&tab=Pose&tool=Rigging&motion=off'
await mkdir(out,{recursive:true})
const chrome=await chromium.launch({channel:'chrome',headless:true})
const open=async()=>{
 const page=await chrome.newPage({acceptDownloads:true,viewport:{width:1500,height:960}})
 page.setDefaultTimeout(40000)
 page.on('console',msg=>{
   if(msg.type()==='error'){errors.push(msg.text());console.error('PAGE',msg.text().slice(0,420))}
   if(msg.type()==='warning')warnings.push(msg.text().slice(0,180))
 })
 page.on('pageerror',err=>{errors.push(err.message);console.error('PAGE',err.message.slice(0,480))})
 return page
}
const p=await open()
const role=(kind,name,page=p)=>page.getByRole(kind,{name,exact:true})
const button=(name,page=p)=>role('button',name,page)
const panel=p.locator('.rig-panel')
const shot=(name,page=p)=>page.screenshot({path:out+name+'.jpg',quality:92})
const wait=(page=p)=>page.waitForFunction(()=>window.forma?.model&&document.documentElement.dataset.ready==='true'&&!forma.loading)
const message=()=>p.evaluate(()=>document.querySelector('.toast').textContent)
const state=(page=p)=>page.evaluate(()=>forma.snapshot())
const click=async(name,root=panel)=>{await button(name,root).click();await wait();assert.deepEqual(errors,[])}
const download=async(label,filename)=>{
 await button('Export').click()
 await exportTextureSize(p,String(process.env.RES||1024))
 const promise=p.waitForEvent('download',{timeout:95000})
 await p.locator('.action-row').filter({has:p.getByText(label,{exact:true})}).click()
 const file=await promise
 await file.saveAs(out+filename)
 await wait()
 return await readFile(out+filename)
}
const hash=data=>createHash('sha256').update(data).digest('hex')
async function readback(data,mode){
 const {json:g}=chunks(data)
 const main=g.nodes.find(x=>x.name==='Fitted body')
 const shape=mode==='shapes'
 const bones=g.skins[main.skin].joints.map(i=>g.nodes[i].name)
 const info=g.nodes.find(x=>x.extras?.ultrahuman).extras.ultrahuman
 assert.equal(new Set(bones).size,1185)
 assert.equal(info.joints,1185)
 assert.equal(info.shapes,shape?51:0)
 assert.equal(bones.filter(x=>x.startsWith('FACIAL_')).length,843)
 assert.ok(bones.includes('head'))
 const target=g.meshes[main.mesh].extras?.targetNames||[]
 if(shape){
   assert.deepEqual(target,poses.map(p=>p.name))
   assert.ok(g.accessors.filter(a=>a.sparse).length>50)
   assert.ok(g.meshes[main.mesh].primitives[0].targets.every(a=>a.NORMAL&&a.POSITION))
 }else assert.equal(target.length,0)
 assert.ok(g.scenes[0].nodes.every(id=>g.nodes[id].skin!=null||g.nodes[id].children))
 const clips=(g.animations||[]).map(a=>[a.name,a.channels.length])
 if(shape)assert.equal(clips[1][1],g.meshes.filter(m=>m.extras?.targetNames).length)
 if(process.env.MULTI)assert.ok(info.weightSets>1&&info.maxInfluences>4)
 const entry={sets:info.weightSets,max:info.maxInfluences,bytes:data.length,bones:bones.length,meshes:g.meshes.length,shapes:target.length,clips,sparse:g.accessors.filter(a=>a.sparse).length}
 try{
   const validate=(await import('../../output/rig/node_modules/gltf-validator/index.js')).default
   const v=await validate.validateBytes(new Uint8Array(data),{maxIssues:10000})
   entry.validation={errors:v.issues.numErrors,warnings:v.issues.numWarnings,codes:[...new Set(v.issues.messages.map(m=>m.code))]}
   await writeFile(out+mode+'.validation.json',JSON.stringify(v,null,2))
   assert.equal(v.issues.numErrors,0);assert.equal(v.issues.numWarnings,0)
 }catch(e){if(e.code!=='ERR_MODULE_NOT_FOUND')throw e}
 console.log('GLB',mode,entry)
 result[mode]=entry
}
async function reopen(file,expected){
 const q=await open()
 try{
   await q.goto(url);await wait(q)
   const event=q.waitForEvent('filechooser');await button('Import',q).click()
   await (await event).setFiles(out+file)
   await q.waitForFunction(()=>window.forma.s.rig&&!forma.loading)
   const actual=await state(q)
   for(const k of ['rig','attachments','head','targets','digits','angles','pose','preset'])assert.deepEqual(actual[k],expected[k])
   await button('Body',q).click()
   assert.equal(await q.locator('.rig-panel').getByText('Neutral shape locked').count(),1)
   await button('Remove rig',q).click();await wait(q)
   const removed=await state(q)
   assert.ok(!removed.rig)
   assert.deepEqual(removed.attachments,Object.fromEntries(Object.entries(expected.attachments).filter(([k])=>!k.startsWith('rig'))))
   assert.equal(await q.locator('.preset:disabled').count(),0)
   await button('Undo (⌘Z)',q).click();await wait(q)
   assert.deepEqual((await state(q)).rig,expected.rig)
 }finally{await q.close()}
}
try{
 await p.goto(url);await wait()
 await role('checkbox','Show clothing').check()
 await shot('before')
 const before=await state()
 await click('Build rig')
 assert.equal(await panel.getByRole('button',{name:/DNA/i}).count(),0)
 const s=await state()
 assert.equal(s.rig?.mode,'shapes',await message())
 assert.deepEqual(s.head,before.head)
 assert.deepEqual(s.pose,before.pose)
 assert.deepEqual(s.targets,before.targets)
 assert.ok(await p.locator('.preset:disabled').count()>0)
 await shot('built')
 console.log('Built',s.rig.mode,Math.round(Object.values(s.attachments).reduce((a,b)=>a+(b.bytes||0),0)/1024))
 await click('Frame expression')
 const control=role('combobox','Mapped expression')
 for(const {name} of poses){
   await control.selectOption(name);await wait()
   assert.ok(await p.evaluate(()=>forma.model.head.raw.some(v=>v>.01)))
   const val=await role('spinbutton','Strength value',panel).inputValue()
   assert.ok(+val>=99.9,'Intensity '+name+' '+val)
 }
 await control.selectOption('mouthSmileLeft')
 await role('spinbutton','Strength value',panel).fill('43')
 await role('spinbutton','Strength value',panel).press('Enter')
 await wait()
 assert.equal(+await role('spinbutton','Strength value',panel).inputValue(),43)
 await shot('expression')
 const faceTest=await state()
 await click('Face',p.locator('.mode-tabs'))
 assert.equal(await panel.getByText('Neutral shape locked').count(),1)
 await click('Manage rig')
 if(process.env.MULTI)await role('combobox','Skin influences').selectOption('all')
 await role('combobox','Animation clip').selectOption(process.env.CLIP||'Idle')
 if(process.env.START)await role('spinbutton','Start (s)').fill(process.env.START)
 if(process.env.END){await role('spinbutton','End (s)').fill(process.env.END);await role('spinbutton','End (s)').press('Tab')}
 await role('checkbox','Include expression review clip').check()
 await shot('clip')
 const posed=await state()
 assert.deepEqual(faceTest.head,posed.head)
 const rig=await download('Animation rig','shapes.glb')
 await readback(rig,'shapes')
 assert.deepEqual(await state(),posed)
 const file=await download('Editable project','shapes.ultrahuman')
 const project=unzipSync(new Uint8Array(file)),proj=JSON.parse(new TextDecoder().decode(project['project.json']))
 assert.deepEqual(proj.rig,posed.rig)
 for(const slot of Object.values(proj.attachments))assert.equal(hash(project['assets/'+slot.id]),slot.id)
 await reopen('shapes.ultrahuman',posed)
 console.log('Reopened portable project, removed, undone')
 if(!process.env.SHORT){
   const pack=await download('Local assembly','assembly.zip')
   const files=unzipSync(new Uint8Array(pack))
   for(const key of ['character.glb','animation.glb','project.json','measurements.csv','preview.png'])assert.ok(files[key].length>0)
   const embedded=JSON.parse(new TextDecoder().decode(files['project.json']))
   assert.equal(embedded.rig,undefined)
   for(const key of ['rigBody','rigFace','rigShapes']){
     assert.equal(embedded.attachments[key],undefined)
     assert.equal(files['assets/'+posed.attachments[key].id],undefined)
   }
   assert.ok(!Object.keys(files).some(key=>/\.dna$/i.test(key)))
   assert.ok(!Object.values(files).some(data=>Buffer.from(data.subarray(0,4)).toString('hex')==='444e4100'))
   assert.deepEqual(embedded.head,posed.head)
   assert.deepEqual(embedded.targets,posed.targets)
   assert.equal(chunks(files['animation.glb']).json.animations[0].name,process.env.CLIP||'Idle')
   assert.deepEqual(await state(),posed)
   result.assembly=pack.length
   console.log('Assembly without internal rig attachments',pack.length)
 }
 await click('Remove rig')
 assert.equal((await state()).rig,undefined)
 await role('radio','Joints only').check()
 await click('Build rig')
 const small=await state()
 assert.equal(small.rig.mode,'joints')
 assert.equal(small.attachments.rigShapes,undefined)
 await role('combobox','Animation clip').selectOption('BodyROM')
 await readback(await download('Animation rig','joints.glb'),'joints')
 assert.equal((await state()).rig.mode,'joints')
 await click('Remove rig')
 await button('Undo (⌘Z)').click();await wait()
 assert.equal((await state()).rig.mode,'joints')
 await button('Redo (⇧⌘Z)').click();await wait()
 assert.equal((await state()).rig,undefined)
 await shot('after')
 assert.deepEqual(errors,[])
 // Only promote a checked production sample. Exploratory QA clips never
 // overwrite files already linked from the inspector.
 if(port==='5849'&&process.env.PUBLISH_SAMPLE==='1'){
  await copyFile(out+'shapes.glb','output/rig/'+slug+(process.env.MULTI?'-full':'')+'-motion.glb')
 }
 console.log('PASS',preset,'both rig modes, 51 expressions, project recovery and undo')
}catch(e){await shot('error').catch(()=>{});console.error(await message().catch(()=>''));throw e}
finally{await writeFile(out+'report.json',JSON.stringify(result,null,2));await chrome.close()}
