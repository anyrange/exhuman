// UI controls drive the player. Inspecting positions and inter-frame timing
// does not write to the editor or drive its clock.
import {chromium} from 'playwright-core'
import assert from 'node:assert/strict'
import {mkdir,writeFile} from 'node:fs/promises'
import {clips} from '../../src/motion/clip.js'
const port=process.env.PORT||5848,root='http://127.0.0.1:'+port+'/'
const out='output/qa/motion-'+port+'/'
await mkdir(out,{recursive:true})
const browser=await chromium.launch({channel:'chrome'})
const report={errors:[],preview:[],retained:[]}
async function open(id,params=''){
 const p=await browser.newPage({acceptDownloads:true,viewport:{width:1440,height:940},reducedMotion:'reduce'})
 p.setDefaultTimeout(30000)
 p.on('pageerror',e=>{console.error(e);report.errors.push(e.message)})
 p.on('console',m=>{if(m.type()==='error')report.errors.push(m.text())})
 await p.goto(root+'?qa=1&preset='+id+'&tab=Pose&tool=Motion&motion=off'+params)
 await ready(p)
 return p
}
const ready=p=>p.waitForFunction(()=>window.forma&&!forma.loading&&!forma.motion.loading&&document.documentElement.dataset.ready==='true')
const button=(p,name)=>p.getByRole('button',{name,exact:true})
const click=async (p,name)=>{await button(p,name).click();await ready(p)}
const seek=async(p,f)=>{
 const track=p.getByRole('slider',{name:'Animation time'})
 const b=await track.boundingBox()
 await track.click({position:{x:(b.width-10)*f+5,y:b.height/2}})
 await ready(p)
}
const view=async(p,file)=>{
  const host=p.locator('#view')
  await host.screenshot({path:out+file+'.jpg',quality:90})
}
async function capture(p){
  return p.evaluate(()=>{
    const x=forma,{motion:m}=x,f=x.stage.model
    const mm=a=>Array.from(a.filter((_,i)=>i%191===0),v=>v*1000)
    return {id:m.id,t:m.time,playing:m.playing,active:m.active,undo:x.undo.length,crop:x.crop,
      pins:x.s.targets,body:mm(f.positions),joints:mm(f.joints),raw:Array.from(f.head.raw),
      full:!!f.positions.every(Number.isFinite)&&!!f.normals.every(Number.isFinite)&&!!f.joints.every(Number.isFinite),
      error:x.stage.renderer.getContext().getError()}
  })
}
function difference(a,b,key='body'){return Math.max(...a[key].map((x,i)=>Math.abs(x-b[key][i])))}
function matches(a,b,tolerance=.02){
  for(const k of ['body','joints','raw'])assert.ok(difference(a,b,k)<tolerance,k+' residual '+difference(a,b,k))
  assert.deepEqual(a.pins,b.pins)
}
let p
try{
  p=await open('asian')
  const base=await capture(p)
  assert.equal(base.active,false)
  const list=p.locator('button[data-clip]')
  assert.equal(await list.count(),18)
  for(const id of Object.keys(clips)){
    const still=id.endsWith('Pose')
    await p.locator('button[data-clip="'+id+'"]').click()
    await ready(p)
    if(!still)await seek(p,.437)
    const x=await capture(p)
    const reportRow={id,t:x.t,body:difference(x,base),face:difference(x,base,'raw'),joints:difference(x,base,'joints'),full:x.full}
    console.log(id,x.t.toFixed(3),'s',reportRow.body.toFixed(2),'mm',reportRow.face.toFixed(3))
    assert.ok(x.active&&x.id===id&&!x.playing&&x.full)
    assert.equal(x.error,0);assert.equal(x.undo,0)
    if(!still)assert.ok(Math.abs(x.t/clips[id].length-.437)<.025)
    if(still)assert.ok(reportRow.face>.02&&reportRow.joints<.001)
    else assert.ok(reportRow.joints>12)
    report.preview.push(reportRow)
    if(still||['Idle','BodyROM','FaceROM','HappyA'].includes(id))await view(p,id)
  }
  await p.keyboard.press('Escape');await ready(p)
  matches(base,await capture(p))
  await p.locator('[data-clip="Idle"]').click();await ready(p)
  await seek(p,.43)
  const combined=await capture(p)
  const tracks=p.getByRole('group',{name:'Preview tracks'})
  await tracks.locator('[data-id="face"]').click()
  const face=await capture(p)
  assert.ok(difference(face,base,'joints')<.001&&difference(face,combined,'raw')<.00001)
  await tracks.locator('[data-id="body"]').click()
  const body=await capture(p)
  assert.ok(difference(body,combined,'joints')<.001&&difference(body,base,'raw')<.00001)
  await tracks.locator('[data-id="both"]').click()
  matches(combined,await capture(p))
  await click(p,'Next frame');const stepped=await capture(p)
  assert.equal(Math.round(stepped.t*30),Math.round(combined.t*30)+1)
  await click(p,'Previous frame')
  await p.getByRole('combobox',{name:'Playback speed'}).selectOption('2')
  await click(p,'Play animation')
  const perf=await p.evaluate(()=>new Promise(resolve=>{
    const m=forma.motion,start=performance.now(),t=m.time
    let prev=t,steps=0
    function sample(now){
      if(prev!==m.time){steps++;prev=m.time}
      if(now-start<2600)requestAnimationFrame(sample)
      else resolve({steps,elapsed:now-start,clock:m.time-t,fps:1000*steps/(now-start)})
    }
    requestAnimationFrame(sample)
  }))
  await click(p,'Pause animation')
  console.log('2x playback',perf)
  report.playback=perf
  assert.ok(perf.clock>2.2&&perf.clock<7&&perf.fps>3)
  const from=(await capture(p)).t
  await click(p,'Play in reverse')
  await p.waitForFunction(t=>forma.motion.time<t-.19,from)
  await click(p,'Pause animation')
  assert.ok((await capture(p)).t<from)
  await click(p,'Stop animation');matches(base,await capture(p))
  await p.close()
  for(const [key,id] of [['asian','Idle'],['ue:Ada','BodyROM'],['ue:Grace','HappyPose']]){
    p=await open(key)
    const start=await capture(p)
    await p.locator('[data-clip="'+id+'"]').click();await ready(p)
    const isStill=id.endsWith('Pose')
    if(!isStill)await seek(p,.368)
    const moving=await capture(p)
    await click(p,isStill?'Keep expression':'Keep this frame')
    const kept=await capture(p)
    assert.ok(!kept.active&&kept.undo===1)
    const row={id,key,error:difference(moving,kept),joints:difference(moving,kept,'joints'),face:difference(moving,kept,'raw')}
    console.log('Kept',row);report.retained.push(row);matches(moving,kept,.005)
    await click(p,'Undo (⌘Z)');matches(start,await capture(p))
    await click(p,'Redo (⇧⌘Z)');matches(kept,await capture(p))
    await p.locator('.top-save').click();await p.waitForFunction(()=>!ultrahuman.loading)
    await p.reload();await ready(p);matches(kept,await capture(p))
    await p.close()
  }
  assert.deepEqual(report.errors,[])
}catch(e){
  console.error(e.stack);report.error=e.message;process.exitCode=1
  if(p&&!p.isClosed())await p.screenshot({path:out+'failure.png'})
}finally{
  await writeFile(out+'checks.json',JSON.stringify(report,null,2))
  await browser.close()
}
