// Detached project, real editor, worker, GL and downloads. A new browser
// context owns *all* project data and cache entries. Never use a shared tab.
// PROJECT=/path/to/actor.ultrahuman [HAIR_FILE=/path/to/override.hair]
// [EXPORT=1] [HIDDEN=1] [REGRESSION=1] [OUT=...] node scripts/hair-studio/dressed.mjs
import assert from 'node:assert/strict'
import {mkdirSync,writeFileSync,readFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {chromium} from 'playwright-core'
import {unzipSync,strFromU8} from 'fflate'

const {PROJECT,HAIR_FILE,OUT='output/playwright/hair-full/dressed',ORIGIN='http://127.0.0.1:5906',EXPORT,HIDDEN,RENDER,VIDEO}=process.env
assert(PROJECT,'Supply a detached project file in PROJECT')
const out=resolve(OUT)
mkdirSync(out,{recursive:true})
const report={errors:[],downloads:[]}
const save=()=>writeFileSync(out+'/dressed.json',JSON.stringify(report,null,2))
const launch={channel:'chrome',headless:true}
const opts={viewport:{width:1470,height:974},deviceScaleFactor:1,reducedMotion:'reduce'}
// Optional repeat runs can share caches inside this test's own fresh profile.
const {QA_CACHE}=process.env
if(QA_CACHE)assert.match(QA_CACHE,/^[a-z0-9-]+$/)
const browser=QA_CACHE?await chromium.launchPersistentContext(resolve('output/playwright/hair-full/profiles',QA_CACHE),{...launch,...opts}):await chromium.launch(launch)
const page=QA_CACHE?browser.pages()[0]:await browser.newPage(opts)
page.setDefaultTimeout(900000)
const fail=m=>{report.errors.push(m);console.error(m)}
page.on('console',m=>{
  if(m.type()==='error'||/GL_INVALID|GL_OUT_OF_MEMORY|context lost/i.test(m.text()))fail(m.text())
  if(m.text().startsWith('[test]'))console.log(m.text())
})
page.on('pageerror',e=>fail(e.stack||e.message))
await page.route('**/*',route=>{
  const u=new URL(route.request().url())
  if(u.origin!==ORIGIN)return route.abort()
  if(u.pathname==='/detached.ultrahuman')return route.fulfill({path:resolve(PROJECT),contentType:'application/octet-stream'})
  if(u.pathname==='/detached.hair'&&HAIR_FILE)return route.fulfill({path:resolve(HAIR_FILE),contentType:'application/octet-stream'})
  return route.continue()
})
await page.addInitScript(()=>{
  // The fixture must settle before the benchmark, even if a prior
  // benchmark stopped while an auto-restored routine was selected.
  for(const k of Object.keys(localStorage))if(k.startsWith('forma.ui.dynamic.'))localStorage.removeItem(k)
  window.jobs=[]
  window.Worker=class extends Worker{
    constructor(url,options){
      super(url,options)
      if(options?.name!=='Dynamic preview')return
      const start=performance.now(),job={count:0}
      jobs.push(job)
      this.addEventListener('message',({data:d})=>{
        const elapsed=performance.now()-start
        if(d.error){job.error=d.stack||d.error;console.log('[test] '+job.error)}
        if(d.progress!=null&&Math.floor(d.progress/10)!==job.progress){
          job.progress=Math.floor(d.progress/10)
          console.log('[test] '+d.progress+'% at '+Math.round(elapsed)+' ms')
        }
        if(d.device&&d.device!==job.device){
          job.device=d.device
          console.log('[test] '+d.device+' at '+Math.round(elapsed)+' ms')
        }
        if(d.device==='hair'){
          job.hairStart??=elapsed
          job.hairMs=elapsed-job.hairStart
        }
        if(d.ready)Object.assign(job,{readyMs:elapsed,restored:d.restored,bodyCached:d.bodyCached,fps:d.fps,
          frames:d.count,clip:d.gameClip?.keys,uncached:!!d.uncached,hairKey:d.hairKey})
        if(d.index!=null){job.count++;job.last=d.index}
      })
    }
  }
  document.addEventListener('click',e=>{
    if(e.target.closest('button')?.textContent.trim()==='Dynamic')window.go=performance.now()
  },true)
})
async function load(){
  await page.goto(ORIGIN+'/editor.html?qa=1&preset=asian&motion=idle')
  await page.waitForFunction(()=>window.forma?.stage?.model&&!forma.loading&&document.documentElement.dataset.ready==='true')
  const summary=await page.evaluate(async ({override,hidden,drape})=>{
    const f=window.forma
    const {readProject}=await import('/src/app/storage.js')
    const state=await readProject(new Uint8Array(await (await fetch('/detached.ultrahuman')).arrayBuffer()),f.library)
    if(override){
      const {readHairFile}=await import('/src/hair-studio/library.js')
      const entry=await readHairFile(new File([await (await fetch('/detached.hair')).blob()],'Example.hair'))
      Object.assign(state.look,{hair:'studio',groom:{...entry.groom,title:entry.name},hairColor:entry.color})
      state.attachments.groom=entry.item
    }
    if(!state.look.groom)throw Error('This project needs a studio hairstyle or a .hair override')
    Object.assign(state.look,{showHair:true,head:'none',clothing:!hidden,shade:'studio'})
    if(drape){
      for(const i of state.wardrobe.items){
        const p=drape.find(v=>v.id===i.id)?.preview
        if(p)i.drape=p
      }
    }
    const start=performance.now()
    await f.replace(state,{newProject:true})
    if(f.saveId||f.s===null)throw Error('Expected detached project')
    f.focus('head',false)
    const {groom,hairColor}=f.s.look
    const {width,gloss,density,clump,curl,hold,coverage=100}=groom
    window.statuses=()=>f.s.wardrobe.items.filter(i=>i.visible).map(i=>[i.type,f.clothing.restStatus(i.id)])
    const gl=f.stage.renderer.getContext(),ext=gl.getExtension('WEBGL_debug_renderer_info')
    return {openMs:performance.now()-start,pose:state.pose,width,gloss,density,clump,curl,hold,coverage,hairColor,clothes:statuses(),
      renderer:ext&&gl.getParameter(ext.UNMASKED_RENDERER_WEBGL),canvas:[gl.drawingBufferWidth,gl.drawingBufferHeight]}
  },{override:!!HAIR_FILE,hidden:!!HIDDEN,drape:process.env.DRAPE?JSON.parse(readFileSync(process.env.DRAPE)):null})
  console.log('Detached',summary)
  assert(summary.clothes.length)
  assert(!await page.evaluate(()=>forma.motion.dynamic),'Dynamic already active before timing')
  if(process.env.REGRESSION==='1')await page.evaluate(()=>forma.motion.setRoutine('standard'))
  await page.waitForFunction(()=>statuses().every(([,v])=>!['Waiting','Settling…'].includes(v)))
  await page.waitForTimeout(360)
  const prepared=await page.evaluate(async()=>{
    const f=forma,st=f.stage.figure.studio
    await st.ensureLocks()
    if(!st.hybrid?.mesh.visible||st.view.mesh.visible)throw Error('Expected a visible hybrid')
    window.baseFit=st.locks
    window.frameTrack=[];window.timing=[]
    for(const [o,k] of [[st,'prepareMotion'],[st,'bakeInput'],[st,'update'],[f.stage,'update'],[f.motion,'startRoutine']]){
      const fn=o[k]
      o[k]=function(...args){
        if(!window.tracking||window.startMs)return fn.apply(this,args)
        const at=performance.now(),label=(o===st?'hair.':'')+k
        try{return fn.apply(this,args)}
        finally{timing.push([label,Math.round(at-window.go),Math.round(performance.now()-at)])}
      }
    }
    f.stage.onRender.add(()=>{
      const p=f.stage.model.preview
      if(!window.tracking||!p?.motion)return
      if(!frameTrack.length)window.startMs=performance.now()-window.go
      if(frameTrack.at(-1)?.time!==f.motion.time)frameTrack.push({at:performance.now(),time:f.motion.time})
    })
    return {clothes:statuses(),key:st.locks.key,buildMs:st.lockStatus.elapsed,cached:st.locks.cached,stats:st.hybrid.stats,parents:st.locks.rig.parentCount}
  })
  console.log('Fitted',prepared)
  assert(!prepared.clothes.some(([,v])=>v==='Fit unavailable'))
  return {...summary,...prepared}
}
const dynamic=page.getByRole('button',{name:'Dynamic',exact:true})
async function start(label){
  await page.evaluate(()=>{window.tracking=true;window.frameTrack=[];window.startMs=null;window.timing=[]})
  await dynamic.click()
  await page.waitForFunction(()=>jobs.at(-1)?.error||window.startMs&&forma.motion.playing&&!forma.motion.baking)
  const result=await page.evaluate(async()=>{
    if(jobs.at(-1)?.error)throw Error(jobs.at(-1).error)
    const s=forma.stage.figure.studio,p=forma.stage.model.preview
    if(p.hairKey!==s.locks.key||!p.motion.every(Number.isFinite)||!p.supportA)throw Error('Bad lock frame')
    const clip=await forma.motion.gameHairClip()
    return {job:jobs.at(-1),workers:jobs.length,clickMs:startMs,timing,clip:clip&&[clip.clipName,clip.motion.length,clip.fps,clip.loop],
      sameFit:s.locks===baseFit,stats:s.hybrid.stats}
  })
  report[label]=result
  save();console.log(label,result)
  assert(result.clip?.[3])
  return result
}
async function stop(){
  await page.evaluate(()=>window.tracking=false)
  await dynamic.click()
  await page.waitForFunction(()=>!forma.motion.dynamic&&!forma.motion.playing&&!forma.stage.model.preview)
  return page.evaluate(async()=>{
    const st=forma.stage.figure.studio
    return {same:st.locks===baseFit,key:st.locks?.key,phase:st.lockStatus.phase,clip:(await forma.motion.gameHairClip())?.motion.length}
  })
}
async function regression(){
  // Reload the detached fixture in this same private context. The warm
  // restart above can simply reconnect to a parked, already decoded job.
  const fitted=await load()
  assert.equal(fitted.key,report.project.key)
  const {job,sameFit,workers}=await start('restored')
  assert(job.restored&&job.bodyCached&&sameFit&&workers===1,'Expected the published Standard loop from storage')
  const rows=report.regression=[]
  for(const change of ['still','clothing','clothing','showHair','showHair']){
    const row=await page.evaluate(async change=>{
      const f=forma,st=f.stage.figure.studio
      const job=jobs[0],locks=baseFit
      const check=message=>{throw Error(change+': '+message)}
      if(change==='still'){
        await f.motion.still(async()=>{
          await new Promise(requestAnimationFrame)
          if(f.stage.model.preview)check('authored model did not replace the animated frame')
          if(st.locks!==locks)check('still replaced the fit')
        })
      }else f.edit(s=>s.look[change]=!s.look[change],'commit')
      const start=performance.now(),first=frameTrack.length,decoded=job.count
      const clothing=f.s.look.clothing!==false,hair=f.s.look.showHair!==false
      let updates=0
      function update(m){if(m.preview)updates++}
      f.stage.onUpdate.add(update)
      try{
        // Observe beyond the 650 ms edit debounce. Count scene changes,
        // distinct rendered poses and worker replies separately.
        for(;;){
          await new Promise(requestAnimationFrame)
          const elapsed=performance.now()-start,p=f.stage.model.preview
          if(job.error)check(job.error)
          if(jobs.length!==1||f.motion.baking||st.locks!==locks)check('unexpected replacement bake')
          if(!f.motion.playing||!f.motion.dynamic)check('playback stopped')
          const frames=frameTrack.length-first,replies=job.count-decoded
          if(elapsed>10000)check('stalled with '+updates+' updates, '+frames+' renders, '+replies+' replies')
          if(elapsed<800||updates<=4||frames<=4||replies<=4||p?.hairKey!==locks.key)continue
          if(st.root.visible!==hair||p.group.visible!==clothing)check('scene visibility disagrees with the controls')
          if(!p.motion?.every(Number.isFinite)||!p.supportA||!p.supportB)check('missing lock or garment data')
          if(hair){
            if(!st.hybrid?.mesh.visible||st.view.mesh.visible)check('hybrid view was not restored')
            const {centers}=st.hybrid.frames,rest=locks.rig.frames.centers
            for(let i=0;i<centers.length;i++){
              const expected=rest[i]+p.motion[i+Math.floor(i/3)]
              if(!(Math.abs(centers[i]-expected)<1e-6))check('visible locks missed the decoded pose')
            }
          }
          return {change,clothing,hair,elapsed,updates,frames,replies,workers:jobs.length,key:p.hairKey}
        }
      }finally{f.stage.onUpdate.delete(update)}
    },change)
    rows.push(row)
    console.log('Regression',row)
    save()
  }
  const stopped=await stop()
  assert(stopped.same&&stopped.clip===job.clip,'Restored Standard track did not survive playback')
}
async function download(type,name){
  const [d]=await Promise.all([page.waitForEvent('download'),page.evaluate(async type=>{
    const {bake}=await import('/src/hair-studio/bake.js')
    await bake(forma,type)
  },type)])
  assert.equal(await d.failure(),null)
  await d.saveAs(out+'/'+name)
  const bytes=readFileSync(out+'/'+name)
  report.downloads.push({name,bytes:bytes.length})
  console.log('Export',name,bytes.length)
  return bytes
}
try{
  report.project=await load()
  save()
  if(process.env.SNAPSHOT){
    const drapes=await page.evaluate(()=>forma.clothing.previewSnapshot().map(({id,preview})=>({id,preview})))
    writeFileSync(resolve(process.env.SNAPSHOT),JSON.stringify(drapes),{mode:0o600})
  }
  if(!HIDDEN&&!process.env.CLEAN){
    report.visibility=await page.evaluate(async compare=>{
      const f=forma,st=f.stage.figure.studio
      const rows=[]
      function buffers(){
        return {
          head:f.model.head.anchor,roots:st.base.prev,fibers:st.view.fibers.out,styled:st.styled.out,contact:st.contact.data,
          original:f.model.positions,shown:f.stage.model.positions,transform:st.root.parent.matrix.elements,
          ...Object.fromEntries(st.wornLayers(f.stage.model).map(({positions},i)=>['layer'+i,positions]))
        }
      }
      const before=compare&&Object.fromEntries(Object.entries(buffers()).map(([k,v])=>[k,v.slice()]))
      function delta(){
        return compare&&Object.fromEntries(Object.entries(buffers()).map(([k,v])=>{
          const a=before[k]
          let max=0,count=0,at=0
          for(let i=0;i<v.length;i++)if(v[i]!==a[i]){
            if(Math.abs(v[i]-a[i])>max){max=Math.abs(v[i]-a[i]);at=i}
            count++
          }
          return [k,[count,max,max&&v[Math.floor(at/3)*3+1]]]
        }))
      }
      for(const visible of [false,true]){
        f.edit(s=>s.look.clothing=visible,'commit')
        await st.ensureLocks()
        rows.push({visible,key:st.locks.key,changed:st.locks!==baseFit,delta:delta()})
      }
      return rows
    },!!process.env.COMPARE)
    console.log('Toggle',JSON.stringify(report.visibility))
    save()
    assert(report.visibility.every(v=>!v.changed))
    await page.evaluate(()=>window.baseFit=forma.stage.figure.studio.locks)
  }
  if(!process.env.NO_MOTION){
    await start('cold')
    await page.waitForFunction(()=>frameTrack.length>=40)
    report.frames=await page.evaluate(()=>frameTrack)
    await page.screenshot({path:out+'/preview.png'})
    report.stopped=await stop()
    console.log('Stopped',report.stopped)
    save()
    assert(report.stopped.same&&report.stopped.clip)
    const warm=await start('warm')
    assert(warm.sameFit&&warm.workers===report.cold.workers)
    await stop()
    if(EXPORT){
      const files=unzipSync(await download('game','game.zip'))
      const manifest=report.game=JSON.parse(strFromU8(files['manifest.json']))
      console.log(manifest.motion)
      assert(manifest.motion.loop&&!manifest.motion.sample)
      assert.equal(manifest.motion.frames,report.cold.clip[1]+1)
      assert.deepEqual(manifest.levels.map(l=>l.id),['near','mid','crowd'])
      for(const l of manifest.levels)assert(files[l.file]&&l.vertices<=l.budget)
      await download('glb','cards.glb')
      await download('live','runtime.zip')
    }
    save()
    if(RENDER||VIDEO){
      await start('measure')
      const {capture}=await import('./dressed-capture.mjs')
      report.capture=await capture(page,out)
      await stop()
    }
    if(process.env.REGRESSION==='1'){
      try{await regression()}
      catch(error){report.errors.push(error.message);throw error}
    }
  }
  assert.deepEqual(report.errors,[])
}finally{
  save()
  await browser.close()
}
