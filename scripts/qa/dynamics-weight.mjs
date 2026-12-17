// Exercise a real range drag and a parked Body loop in an isolated profile.
// Count work directly so a fast disk cache cannot conceal another bake.
import assert from 'node:assert/strict'
import {chromium} from 'playwright-core'

const browser=await chromium.launch({channel:'chrome'})
try{
  const page=await browser.newPage({viewport:{width:1440,height:900},reducedMotion:'reduce'})
  page.setDefaultTimeout(180000)
  const errors=[]
  let workers=0,settles=0
  page.on('worker',w=>{if(w.url().includes('preview-worker'))workers++})
  page.on('pageerror',e=>errors.push(e.message))
  page.on('request',r=>{if(r.url().includes('/api/clothing/bake'))settles++})
  const button=name=>page.getByRole('button',{name,exact:true})
  const weight=page.getByRole('slider',{name:'Weight',exact:true})
  const body=()=>page.locator('nav').getByRole('button',{name:'Body',exact:true}).click()
  const playing=()=>page.waitForFunction(()=>forma.motion.dynamic&&forma.motion.playing&&!forma.motion.baking&&!!forma.stage.model.preview)
  const url=new URL('?qa=1&preset=asian&tab=Body&motion=off',process.env.HUMANOIT_URL||'http://127.0.0.1:5848/')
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
  })
  await button('Dynamic').click()
  await playing()
  assert.equal(workers,1)
  await button('Dynamics').click()
  await weight.scrollIntoViewIfNeeded()
  await page.evaluate(()=>{
    const {stage,model,undo}=forma,{studio}=stage.figure
    window.before={state:JSON.stringify(forma.snapshot()),model,undo:undo.length,view:studio.view,
      contact:studio.contact,draws:0,rebuilds:0,loads:[]}
    const update=stage.update
    stage.update=function(...args){
      const r=update.apply(this,args)
      before.draws++
      if(studio.view!==before.view||studio.contact!==before.contact)before.rebuilds++
      before.loads.push(stage.model.dynamics?.loads[0])
      return r
    }
  })
  const box=await weight.boundingBox(),y=box.y+box.height/2
  await page.mouse.move(box.x+box.width/3,y)
  await page.mouse.down()
  await page.mouse.move(box.x+box.width*.1,y,{steps:8})
  await page.mouse.move(box.x+box.width*.85,y,{steps:16})
  await page.mouse.up()
  const result=await page.evaluate(async()=>{
    const slider=document.querySelector('input[aria-label="Weight"]')
    const drag=+slider.value,draws=before.draws
    const frame=()=>new Promise(requestAnimationFrame)
    for(const value of [10,250,180]){
      slider.value=value
      slider.dispatchEvent(new Event('input',{bubbles:true}))
    }
    await frame()
    slider.dispatchEvent(new Event('change',{bubbles:true}))
    await frame()
    return {drag,draws,burst:before.draws-draws,loads:new Set(before.loads).size,rebuilds:before.rebuilds,
      weight:forma.dynamics.settings().weight,
      unchanged:before.model===forma.model&&before.undo===forma.undo.length&&!forma.pending&&
        before.view!=null&&JSON.stringify(forma.snapshot())===before.state}
  })
  console.log('Live load',result)
  assert.ok(result.drag>220&&result.draws>2&&result.loads>2)
  assert.equal(result.burst,1)
  assert.equal(result.weight,180)
  assert.equal(result.rebuilds,0)
  assert.ok(result.unchanged)
  await button('Revert').click()
  assert.equal(await weight.inputValue(),'100')
  await button('0%').click()
  assert.equal(await weight.inputValue(),'0')
  await body()
  await playing()
  assert.equal(workers,1,'Returning from a load test started a new Body worker')
  await button('Dynamics').click()
  assert.equal(await weight.inputValue(),'100')
  await button('200%').click()
  await button('Apply weight').click()
  assert.ok(await page.evaluate(()=>forma.s.dynamics.weight===200&&forma.undo.length===before.undo+1))
  await body()
  await playing()
  assert.equal(workers,2,'Explicit project change must update the loop')
  await button('Dynamic').click()
  await page.evaluate(async()=>{
    const {createWardrobe,addGarment}=await import('/src/clothing/wardrobe.js')
    forma.edit(s=>{
      s.wardrobe=createWardrobe()
      addGarment(s.wardrobe,'sweater')
    })
    forma.switchTab('Dynamics',false,'Load')
    const [{instance}]=forma.clothing.instances()
    const update=instance.update
    window.topFit={instance,shift:forma.stage.model.dynamics.shift,updates:0}
    instance.update=function(...args){topFit.updates++;return update.apply(this,args)}
  })
  assert.equal(await weight.inputValue(),'200')
  await button('0%').click()
  // Allow the automatic garment settle timer to fire if it was scheduled.
  await page.waitForTimeout(500)
  assert.ok(await page.evaluate(()=>{
    const {instance,shift,updates}=topFit
    const delta=forma.stage.model.dynamics.shift.clone().sub(shift)
    return updates===0&&delta.length()>0&&instance.group.position.equals(delta)
  }),'The top must follow the torso without a full refit')
  await body()
  assert.ok(await page.evaluate(()=>topFit.updates>0&&topFit.instance.group.position.length()===0))
  assert.equal(settles,0)
  assert.deepEqual(errors,[])
  console.log('Original loop reused. Explicit Apply generated one new loop.')
}finally{await browser.close()}
