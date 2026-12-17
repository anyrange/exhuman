// Exercise the actual range input on a fresh project. Check work counts rather
// than imposing a machine-specific frame budget on the regression test.
import assert from 'node:assert/strict'
import {chromium} from 'playwright-core'

const browser=await chromium.launch({channel:'chrome'})
try{
  const page=await browser.newPage({viewport:{width:1440,height:900},reducedMotion:'reduce'})
  const errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  page.on('console',m=>{if(m.type()==='error')errors.push(m.text())})
  let workers=0
  page.on('worker',w=>{if(w.url().includes('preview-worker'))workers++})
  const url=new URL('?qa=1&preset=asian&tab=Body&tool=Params&motion=off',process.env.HUMANOIT_URL||'http://127.0.0.1:5848/editor')
  await page.goto(url.href+'&chest=breasts&hips=glutes')
  await page.waitForFunction(()=>window.humanoit&&!humanoit.loading)
  const torso=await page.evaluate(()=>{
    const ctx=window.humanoit,items=ctx.clothing.instances()
    let fits=0,garments=0,previews=0
    function count(obj,key,inc){
      const fn=obj[key]
      obj[key]=function(...args){inc();return fn.apply(this,args)}
    }
    count(ctx,'fitIdentity',()=>fits++)
    count(ctx.stage,'previewSurface',()=>previews++)
    for(const {instance} of items)count(instance,'update',()=>garments++)
    const tracks=[...document.querySelectorAll('.fields .track')].filter(t=>/^(Breast|Glute) /.test(t.ariaLabel))
    const history=ctx.undo.length
    for(const track of tracks){
      const before=fits,updates=garments
      for(const value of [track.max,track.min,track.max]){
        track.value=value
        track.dispatchEvent(new Event('input',{bubbles:true}))
        if(fits!==before||garments!==updates)throw Error('Full fit while dragging '+track.ariaLabel)
        if(ctx.stage.look.shade!=='studio'||items.some(({instance})=>!instance.group.visible))
          throw Error('Appearance changed while dragging '+track.ariaLabel)
      }
      track.dispatchEvent(new Event('change',{bubbles:true}))
    }
    return {controls:tracks.length,outfit:items.length,previews,fits,history:ctx.undo.length-history}
  })
  console.log('Dressed torso drag',torso)
  assert.equal(torso.outfit,2)
  assert.ok(torso.controls>=30)
  assert.equal(torso.previews,torso.controls*3)
  assert.equal(torso.fits,torso.controls)
  assert.equal(torso.history,torso.controls)
  await page.goto(url.href)
  await page.waitForFunction(()=>window.forma&&!forma.loading)
  await page.evaluate(async()=>{
    const {settings}=await import('/src/hair-studio/curves.js')
    const {createWardrobe,addGarment}=await import('/src/clothing/wardrobe.js')
    forma.edit(s=>{
      s.wardrobe=createWardrobe()
      addGarment(s.wardrobe,'ribbon')
      Object.assign(s.look,{hair:'studio',showHair:true,clothing:true,groom:{...settings('cascade'),density:20000}})
    })
    const {studio}=forma.stage.figure
    const [{instance}]=forma.clothing.instances()
    const locks=await studio.ensureLocks()
    if(studio.mode!=='Hybrid'||!studio.hybrid.mesh.visible||studio.view.mesh.visible)throw Error('Expected Hybrid by default')
    window.before={view:studio.view,locks,contact:studio.contact,garment:instance.positions.slice()}
    const track=document.querySelector('.fields [data-control="4"] .track')
    track.closest('details').open=true
    track.scrollIntoView({block:'center'})
  })
  const hair=page.locator('.show-hair input'),cloth=page.locator('.show-clothes input')
  await hair.uncheck()
  await cloth.uncheck()
  const report=await page.evaluate(async()=>{
    const {stage,undo,model}=forma,{studio}=stage.figure
    const track=document.querySelector('.fields [data-control="4"] .track')
    const initial=model.values[4],history=undo.length
    const samples=[],restore=[]
    let timing,rebuilds=0,pressure=0
    for(const [obj,method,key] of [[forma,'fitIdentity','body'],[studio,'update','hair'],[stage,'update','stage'],[forma.dynamics,'update','pressure']]){
      const orig=obj[method]
      restore.push(()=>obj[method]=orig)
      obj[method]=function(...args){
        const start=performance.now(),view=studio.view
        const result=orig.apply(this,args)
        if(key==='pressure')pressure++
        if(key==='hair'&&studio.view!==view)rebuilds++
        if(timing)timing[key]=performance.now()-start
        return result
      }
    }
    const frame=()=>new Promise(requestAnimationFrame)
    let last=await frame()
    for(let i=0;i<26;i++){
      timing={}
      track.value=initial+1+i*.32
      const start=performance.now()
      track.dispatchEvent(new Event('input',{bubbles:true}))
      timing.input=performance.now()-start
      const now=await frame()
      timing.frame=now-last
      last=now
      if(i>=6)samples.push(timing)
    }
    timing=null
    track.dispatchEvent(new Event('change',{bubbles:true}))
    for(const fn of restore)fn()
    const times={}
    // The solver can coalesce input and deliver its answer in a later frame.
    // Report actual calls only, without counting an idle frame as a fast fit.
    for(const key of new Set(samples.flatMap(Object.keys))){
      const ms=samples.map(row=>row[key]).filter(Number.isFinite).sort((a,b)=>a-b)
      times[key]=[.5,.95].map(p=>+ms[Math.ceil(ms.length*p)-1].toFixed(2))
    }
    const gl=stage.renderer.getContext(),debug=gl.getExtension('WEBGL_debug_renderer_info')
    return {times,rebuilds,pressure,history:undo.length-history,initial,final:forma.model.values[4],
      backend:debug&&gl.getParameter(debug.UNMASKED_RENDERER_WEBGL),dpr:devicePixelRatio}
  })
  console.log('Waist drag, median / p95 ms',report)
  assert.deepEqual(errors,[])
  assert.ok(report.final>report.initial+1)
  assert.equal(report.history,1)
  assert.equal(report.pressure,0)
  assert.equal(report.rebuilds,0,'Hidden strands rebuilt during a body edit')
  assert.equal(workers,0)
  await hair.check()
  assert.ok(await page.evaluate(async()=>{
    const {studio}=forma.stage.figure
    const locks=await studio.ensureLocks()
    return studio.root.visible&&studio.view!==before.view&&studio.contact!==before.contact&&
      locks!==before.locks&&studio.hybrid.mesh.visible&&!studio.view.mesh.visible&&
      studio.view.fibers.out.every(Number.isFinite)&&!forma.clothing.instances().length
  }),'Revealing hair must fit the edited body')
  await cloth.check()
  assert.ok(await page.evaluate(()=>{
    const [{instance}]=forma.clothing.instances()
    return instance.positions.some((x,i)=>x!==before.garment[i])
  }),'Revealing clothing must fit the edited body')
  // Test the pointer capture path with an outfit equipped. The temporary
  // sculpt view should carry the current hair with the skull until release.
  const field=page.locator('.fields [data-control="4"] .track')
  await field.scrollIntoViewIfNeeded()
  const box=await field.boundingBox(),x=box.x+box.width/2,y=box.y+box.height/2
  await page.mouse.move(x,y)
  await page.evaluate(async()=>{
    const {studio}=forma.stage.figure
    window.before={view:studio.view,locks:await studio.ensureLocks(),waist:forma.s.targets[4]}
  })
  await page.mouse.down()
  await page.mouse.move(x-10,y,{steps:5})
  assert.ok(await page.evaluate(()=>!!forma.pending&&forma.s.targets[4]!==before.waist))
  assert.ok(await page.evaluate(()=>{
    const {studio}=forma.stage.figure
    return studio.view===before.view&&studio.locks===before.locks&&studio.hybrid.mesh.visible
  }),'Refitted visible hair mid-drag')
  await page.mouse.up()
  assert.ok(await page.evaluate(async()=>{
    const {studio}=forma.stage.figure
    return !forma.pending&&studio.view!==before.view&&await studio.ensureLocks()!==before.locks
  }))
  await hair.uncheck()
  await cloth.uncheck()
  await page.evaluate(()=>forma.travel(-1))
  assert.ok(await cloth.isChecked())
  await page.evaluate(()=>forma.travel(1))
  assert.ok(!await cloth.isChecked())
  assert.ok(await page.evaluate(async()=>{
    const {previewInput}=await import('/src/motion/preview-input.js')
    const {studio}=forma.stage.figure
    forma.edit(s=>s.targets[4]=70,'commit',{measure:true})
    const old=studio.view
    const settings=forma.s.look.groom
    await studio.prepareMotion(forma.model,settings)
    const {groom}=previewInput(forma,'standard')
    // The reference renderer must still receive the same current, fitted
    // guide paths without changing the project's preferred renderer.
    const reference=studio.bakeInput(forma.model,{...settings,renderMode:'strands'})
    return !studio.root.visible&&old!==studio.view&&groom.lockKey===studio.locks.key&&
      groom.rig===studio.locks.rig&&!groom.fibers&&!groom.rest&&
      reference.fibers.out===studio.view.fibers.out&&reference.rest.every((v,i)=>v===studio.styled.out[i])
  }),'An explicit bake must receive the current lock rig or reference guides even when hidden')
  // A project can open with no strand buffers at all. Bake a small cut
  // and verify that making it visible picks up the current playback frame.
  await page.goto(url.href)
  await page.waitForFunction(()=>window.forma&&!forma.loading)
  assert.ok(await page.evaluate(async()=>{
    const {settings}=await import('/src/hair-studio/curves.js')
    forma.edit(s=>Object.assign(s.look,{hair:'studio',showHair:false,groom:{...settings('bob'),density:1100}}))
    return !forma.stage.figure.studio.view
  }))
  const dynamic=page.getByRole('button',{name:'Dynamic',exact:true})
  await dynamic.click()
  await page.waitForFunction(()=>!forma.motion.dynamic||forma.motion.playing&&!forma.motion.baking&&forma.stage.model.preview,null,{timeout:180000})
  assert.deepEqual(errors,[])
  assert.ok(await page.evaluate(async()=>{
    const {previewInput}=await import('/src/motion/preview-input.js')
    const {studio}=forma.stage.figure,old=studio.view,locks=studio.locks
    await studio.prepareMotion(forma.model,forma.s.look.groom)
    const {groom}=previewInput(forma,forma.motion.template)
    const preview=forma.stage.model.preview
    return !studio.root.visible&&!!preview?.motion&&old===studio.view&&locks===studio.locks&&
      groom.rig===locks.rig&&groom.lockKey===preview.hairKey
  }),'The moving head must not invalidate the fitted rest geometry for the same bake')
  await hair.check()
  await page.waitForFunction(()=>forma.stage.figure.studio.root.visible&&forma.stage.model.preview?.motion.some(v=>Math.abs(v)>.00001))
  assert.ok(await page.evaluate(()=>{
    const {studio}=forma.stage.figure
    const {motion,hairKey}=forma.stage.model.preview
    const rest=studio.locks.rig.frames.centers,posed=studio.hybrid.frames.centers
    return !forma.motion.baking&&studio.hybrid.mesh.visible&&!studio.view.mesh.visible&&
      studio.locks.key===hairKey&&posed.length===rest.length&&motion.length===rest.length/3*4&&
      posed.every((v,i)=>Math.abs(v-rest[i]-motion[i+Math.floor(i/3)])<1e-6)
  }))
  await dynamic.click()
  assert.deepEqual(errors,[])
  console.log('Reveal, pointer release, undo/redo and hidden Dynamic bake passed')
}finally{await browser.close()}
