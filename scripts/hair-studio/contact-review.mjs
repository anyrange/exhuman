// Detached artist review. Supply an exported project and optionally its
// fitted clothing snapshot. Keep the test profile separate from the editor.
// No performance instrumentation. Every movie frame displays a decoded pose.
import {chromium} from 'playwright-core'
import {readFileSync,mkdirSync,writeFileSync} from 'node:fs'
import {resolve} from 'node:path'
import assert from 'node:assert/strict'
import {unzipSync,strFromU8} from 'fflate'
const {PROJECT,DRAPE,ORIGIN='http://127.0.0.1:5906',TAG='contact-review',QA_CACHE,FRICTION,COLD,FILM,CHECK,UNREADY}=process.env
assert(PROJECT&&/^[\w-]+$/.test(TAG))
const out=resolve('output/playwright/hair-shear',TAG)
mkdirSync(out,{recursive:true})
const options={channel:'chrome',headless:true,viewport:{width:1470,height:974},deviceScaleFactor:1,reducedMotion:'reduce'}
if(QA_CACHE)assert.match(QA_CACHE,/^[a-z0-9-]+$/)
const browser=QA_CACHE?await chromium.launchPersistentContext(resolve('output/playwright/hair-shear/profiles',QA_CACHE),options):await chromium.launch(options)
const p=QA_CACHE?browser.pages()[0]:await browser.newPage(options)
const errors=[],result={errors}
const save=()=>writeFileSync(out+'/review.json',JSON.stringify(result,null,2))
async function inspectVisibility(){
  const samples=await p.evaluate(async()=>{
    const f=forma,st=f.stage.figure.studio,out=[]
    for(const [prop,visible] of [['showHair',false],['showHair',true],['clothing',false],['clothing',true]]){
      f.edit(s=>s.look[prop]=visible,'commit')
      await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))
      out.push({prop,visible,live:f.motion.provisional,fit:st.locks===bake,
        hair:st.root.visible,hybrid:st.hybrid?.mesh.visible,dense:st.view?.mesh.visible,
        outfit:f.stage.model.preview?.group.visible,playing:f.motion.playing})
    }
    return out
  })
  ;(result.visibility??=[]).push(samples)
  save()
  for(const s of samples){
    assert(s.fit&&s.playing,'A visibility change interrupted playback or replaced the fit')
    if(s.prop==='showHair')assert.equal(s.hair,s.visible)
    else if(!s.live)assert.equal(s.outfit,s.visible)
    if(s.hair)assert(s.hybrid&&!s.dense,'Expected the Hybrid renderer after a visibility change')
  }
}
async function download(type,file){
  const [asset]=await Promise.all([p.waitForEvent('download'),p.evaluate(async type=>{
    const {bake}=await import('/src/hair-studio/bake.js')
    await bake(forma,type)
  },type)])
  assert.equal(await asset.failure(),null)
  await asset.saveAs(out+'/'+file)
  const bytes=readFileSync(out+'/'+file)
  result.downloads[file]=bytes.length
  return bytes
}
p.setDefaultTimeout(180000)
const error=e=>{errors.push(e);console.log(e.slice(0,640))}
p.on('pageerror',e=>error(e.stack||e.message))
p.on('console',m=>{
  const s=m.text()
  if(m.type()==='error'||/GL_INVALID|GL_OUT_OF_MEMORY|context lost|Live routine unavailable/i.test(s))error(s)
  else if(s.startsWith('[review]'))console.log(s)
})
await p.route('**/*',r=>{
  const u=new URL(r.request().url())
  if(u.origin!==ORIGIN)return r.abort()
  if(u.pathname==='/actor.ultrahuman')return r.fulfill({path:resolve(PROJECT),contentType:'application/octet-stream'})
  return r.continue()
})
try{
  await p.addInitScript(()=>{
    for(const k of Object.keys(localStorage))if(k.startsWith('forma.ui.dynamic.'))localStorage.removeItem(k)
  })
  await p.goto(ORIGIN+'/editor.html?qa=1&preset=asian&motion=idle')
  await p.waitForFunction(()=>window.forma?.stage?.model&&!forma.loading&&document.documentElement.dataset.ready==='true')
  await p.evaluate(async({drape,friction})=>{
    const f=forma
    const {readProject}=await import('/src/app/storage.js')
    const state=await readProject(new Uint8Array(await (await fetch('/actor.ultrahuman')).arrayBuffer()),f.library)
    const {groom}=state.look
    if(!groom)throw Error('Use a project with a fitted Hair Studio style.')
    if(friction!==undefined)groom.friction=Number(friction)
    Object.assign(state.look,{showHair:true,head:'none',clothing:true,shade:'studio'})
    for(const item of state.wardrobe.items){
      const fit=drape?.find(v=>v.id===item.id)?.preview
      if(fit)item.drape=fit
    }
    await f.replace(state,{newProject:true})
    if(f.saveId)throw Error('Expected a detached project')
    f.focus('head',false)
    f.motion.setRoutine('standard')
    window.settled=()=>f.s.wardrobe.items.filter(i=>i.visible).every(i=>!['Waiting','Settling…'].includes(f.clothing.restStatus(i.id)))
  },{drape:DRAPE&&JSON.parse(readFileSync(DRAPE)),friction:FRICTION})
  await p.waitForFunction(()=>settled())
  await p.waitForTimeout(240)
  result.source=await p.evaluate(async unready=>{
    const f=forma,st=f.stage.figure.studio
    if(!unready)await st.ensureLocks()
    window.bake=st.locks
    window.review={states:[],liveMotion:false,liveFan:false,exactFan:false,wrongFit:false,attaching:false,dense:false}
    const update=f.stage.update
    f.stage.update=function(m,...args){
      const res=update.call(this,m,...args)
      if(m.preview||m.routinePreview){
        const state=m.routinePreview?'live':'exact'
        if(review.states.at(-1)!==state){
          review.states.push(state)
          console.log('[review] '+state)
        }
        if(!bake&&st.locks)window.bake=st.locks
        if(bake&&st.locks!==bake)review.wrongFit=true
        if(!st.locks&&m.routinePreview){
          review.attaching=true
          if(st.simulation)review.dense=true
        }
        if(m.routinePreview&&st.simulation){
          if(st.simulation.delta.some(v=>v!==0))review.liveMotion=true
          if(st.simulation.fan?.some(v=>v>0))review.liveFan=true
        }
        if(m.preview?.fan?.some(v=>v!==0))review.exactFan=true
      }
      return res
    }
    return {name:f.s.look.groom.title,grip:f.s.look.groom.friction??100,cut:f.s.look.groom.cut,key:bake?.key,locks:bake?.rig.parent.length}
  },UNREADY)
  console.log('[review] Ready',result.source)
  save()
  const dynamic=p.getByRole('button',{name:'Dynamic',exact:true})
  const exact=()=>p.waitForFunction(()=>forma.stage.model.preview?.fan&&forma.motion.playing&&!forma.motion.baking)
  await dynamic.click()
  await p.waitForFunction(()=>review.states.length)
  if(await p.evaluate(()=>forma.motion.provisional)){
    await p.waitForFunction(()=>review.liveMotion||forma.stage.model.preview)
    if(process.env.VISIBILITY)await inspectVisibility()
    await p.screenshot({path:out+'/live.jpg',quality:94})
    if(CHECK&&await p.evaluate(()=>forma.motion.provisional)){
      await p.evaluate(()=>forma.motion.pause())
      const t=await p.evaluate(()=>forma.motion.time)
      await p.waitForTimeout(200)
      assert.equal(await p.evaluate(()=>forma.motion.time),t)
      await p.evaluate(()=>forma.motion.play())
    }
  }
  await exact()
  await p.waitForTimeout(500)
  if(process.env.VISIBILITY)await inspectVisibility()
  result.path=await p.evaluate(()=>review)
  result.reuse=await p.evaluate(()=>{
    const {bodyCached,hairCached}=forma.motion.clothStats??{}
    return {bodyCached,hairCached}
  })
  console.log('[review] Restored',result.reuse)
  if(process.env.REUSE_BODY)assert.equal(result.reuse.bodyCached,true,'A hair edit must keep the exact garment track')
  if(process.env.REUSE_HAIR)assert.equal(result.reuse.hairCached,true,'Expected the finished hair track')
  if(UNREADY){
    Object.assign(result.source,await p.evaluate(()=>({key:bake.key,locks:bake.rig.parent.length})))
    assert(result.path.attaching&&!result.path.dense)
  }
  await p.screenshot({path:out+'/exact.jpg',quality:94})
  console.log('[review] Handoff',result.path)
  save()
  if(COLD)assert.deepEqual(result.path.states,['live','exact'])
  assert(!result.path.wrongFit)
  assert.equal(await p.evaluate(()=>forma.stage.model.preview.hairKey===bake.key),true)
  if(CHECK){
    await dynamic.click()
    await p.waitForFunction(()=>!forma.motion.dynamic&&!forma.stage.model.preview)
    await p.evaluate(()=>review.states=[])
    await dynamic.click()
    await exact()
    result.restart=await p.evaluate(()=>review.states)
    assert.deepEqual(result.restart,['exact'])
  }
  if(FILM){
    const {capture}=await import('./dressed-capture.mjs')
    process.env.VIDEO='1'
    delete process.env.RENDER
    result.clip=(await capture(p,out)).movie
  }
  if(process.env.TARGETS){
    await dynamic.click()
    await p.waitForFunction(()=>!forma.motion.dynamic&&!forma.stage.model.preview)
    const {reviewTargets}=await import('./portrait-review.mjs')
    await reviewTargets(p,out,result)
  }else if(process.env.PACK){
    await dynamic.click()
    await p.waitForFunction(()=>!forma.motion.dynamic&&!forma.stage.model.preview)
    result.downloads={}
    const files=unzipSync(await download('game','game.zip'))
    const manifest=result.game=JSON.parse(strFromU8(files['manifest.json']))
    assert(manifest.motion.loop&&!manifest.motion.sample)
    assert.deepEqual(manifest.levels.map(l=>l.id),['near','mid','crowd'])
    for(const l of manifest.levels)assert(files[l.file]&&l.vertices<=l.budget)
    assert.equal((await download('glb','cards.glb')).subarray(0,4).toString(),'glTF')
    const archive=unzipSync(await download('live','runtime.zip'))
    assert(archive['locks/manifest.json']&&archive['style.json'])
    console.log('[review] Exported',manifest.motion,result.downloads)
  }
  assert.deepEqual(errors,[])
}finally{
  save()
  await browser.close()
}
