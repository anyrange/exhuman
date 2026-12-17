// Exercise the viewport wheel with multiple pointer events per display frame.
// Compare live buffers to a fresh reconstruction, never to a saved project.
import assert from 'node:assert/strict'
import {chromium} from 'playwright-core'
// For throughput checks, remove headless Chrome's usual 60 Hz cap.
const args=process.env.UNCAPPED?['--disable-frame-rate-limit','--disable-gpu-vsync']:[]
const browser=await chromium.launch({channel:'chrome',args})
try{
  const page=await browser.newPage({viewport:{width:1560,height:1000},reducedMotion:'reduce'})
  const errors=[]
  page.on('response',r=>{if(r.status()>=400)console.error(r.status(),r.url())})
  page.on('pageerror',err=>errors.push(err.message))
  page.on('console',m=>{if(m.type()==='error')errors.push(m.text())})
  const ready=()=>page.waitForFunction(()=>window.forma&&!forma.loading&&!forma.pending)
  await page.goto(new URL('?qa=1&preset=asian&tab=Body&tool=Blend&motion=off',process.env.HUMANOIT_URL||'http://127.0.0.1:5848/').href)
  await ready()
  // Exercise all three input slots even in a single-design installation.
  // Repeat the available source in this disposable browser only.
  if(process.env.THREE_SOURCES)await page.evaluate(()=>{
    const choices=forma.presetChoices()
    forma.presetChoices=()=>Array.from({length:3},(_,i)=>choices[i%choices.length])
  })
  const hash=()=>page.evaluate(async()=>{
    const m=forma.model
    const bytes=await new Blob([m.positions,m.normals,m.restPositions,m.joints,m.raw,m.skin.weights,JSON.stringify(m.values)]).arrayBuffer()
    return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)))
  })
  const down=async part=>{
    const box=await page.locator('[data-body-region="'+part+'"]').first().boundingBox()
    const x=box.x+box.width/2,y=box.y+box.height/2
    await page.mouse.move(x,y)
    await page.mouse.down()
    await page.mouse.move(x,y-16)
    await page.waitForFunction(()=>!forma.loading&&!!forma.pending)
    return {x,y}
  }
  const start=await hash()
  for(const part of ['bicep_l','thigh_l','calf_l']){
    const pos=await down(part)
    const report=await page.evaluate(async({x,y})=>{
      const c=forma,edit=c.edit,history=c.undo.length,revision=c.body.native.revision
      const times=[],intervals=[]
      c.edit=function(...args){
        const t=performance.now()
        try{return edit.apply(this,args)}finally{times.push(performance.now()-t)}
      }
      const frame=()=>new Promise(requestAnimationFrame)
      const send=a=>window.dispatchEvent(new PointerEvent('pointermove',{pointerId:1,clientX:x+58*Math.sin(a),clientY:y-58*Math.cos(a)}))
      let last=await frame()
      for(let i=0;i<36;i++){
        for(let j=0;j<3;j++)send((i+j/3)*Math.PI/18)
        const next=await frame()
        intervals.push(next-last)
        last=next
      }
      c.edit=edit
      window.liveMesh=c.model.positions.slice()
      const stats=a=>a.slice(5).sort((a,b)=>a-b).filter((_,i)=>i===15||i===29).map(x=>+x.toFixed(2))
      return {samples:times.length,editMs:stats(times),frameMs:stats(intervals),refits:c.body.native.revision-revision,history}
    },pos)
    await page.mouse.up()
    await ready()
    const released=await hash()
    const result=await page.evaluate(async()=>{
      const c=forma,p=c.model.positions
      let max=0,sum=0
      for(let i=0;i<p.length;i+=3){
        const d=1000*Math.hypot(p[i]-liveMesh[i],p[i+1]-liveMesh[i+1],p[i+2]-liveMesh[i+2])
        max=Math.max(max,d);sum+=d*d
      }
      await c.prepareBlend()
      c.draw()
      return {maxMm:max,rmsMm:Math.sqrt(sum*3/p.length),undo:c.undo.length}
    })
    console.log(part,'median / p95',report,result)
    assert.deepEqual(await hash(),released)
    assert.equal(result.undo,report.history+1)
    assert.equal(report.samples,36)
    assert.equal(report.refits,0)
    assert.ok(result.rmsMm<1&&result.maxMm<5)
  }
  const before=await hash()
  assert.notDeepEqual(before,start)
  const undo=await page.evaluate(()=>forma.undo.length)
  for(const cancel of [true,false]){
    const {x,y}=await down('forearm_l')
    await page.mouse.move(x+60,y)
    if(cancel)await page.keyboard.press('Escape')
    else await page.mouse.move(x,y)
    await page.mouse.up()
    await ready()
    assert.deepEqual(await hash(),before)
    assert.equal(await page.evaluate(()=>forma.undo.length),undo)
  }
  for(const name of ['Undo (⌘Z)','Redo (⇧⌘Z)']){
    await page.getByRole('button',{name,exact:true}).click()
    await ready()
    if(name.startsWith('Undo'))assert.notDeepEqual(await hash(),before)
    else assert.deepEqual(await hash(),before)
  }
  // End a drag before the queued frame fires. Commit the latest weight
  // exactly once, with no late frame reopening the edit after release.
  const quick=await page.evaluate(async()=>{
    const c=forma,mark=document.querySelector('[data-body-region="forearm_l"]')
    const r=mark.getBoundingClientRect(),clientX=r.x+r.width/2,y=r.y+r.height/2
    const event=(name,clientY)=>new PointerEvent(name,{pointerId:42,clientX,clientY,bubbles:true})
    mark.dispatchEvent(event('pointerdown',y))
    window.dispatchEvent(event('pointermove',y-10))
    window.dispatchEvent(event('pointermove',y-50))
    window.dispatchEvent(event('pointerup',y-50))
    while(c.loading)await new Promise(requestAnimationFrame)
    await new Promise(requestAnimationFrame)
    return {pending:!!c.pending,region:c.s.layers.at(-1).region,w:c.s.layers.at(-1).sources[0].weight,undo:c.undo.length}
  })
  assert.equal(quick.pending,false)
  assert.equal(quick.region,'forearm_l')
  assert.equal(quick.undo,undo+1)
  assert.ok(Math.abs(quick.w-50/83)<1e-5)
  const pad=page.locator('.blend-pad').first()
  await pad.scrollIntoViewIfNeeded()
  const box=await pad.boundingBox(),x=box.x+box.width/2
  await page.mouse.move(x,box.y+box.height*.3)
  await page.mouse.down()
  const right=await page.evaluate(()=>forma.s.layers.at(-1).sources.length===3)
  await page.mouse.move(x+box.width*(right?.3:0),box.y+box.height*(right?.65:.14),{steps:8})
  await page.mouse.up()
  await ready()
  assert.ok(await page.evaluate(i=>forma.s.layers.at(-1).sources[i].weight>.45&&!forma.model.blendPreview,right?2:0))
  const panel=await hash()
  await page.evaluate(async()=>{await forma.prepareBlend();forma.draw();forma.switchSub('Params')})
  assert.deepEqual(await hash(),panel)
  assert.ok(await page.evaluate(()=>forma.bounds.length===30&&forma.bounds.every(r=>Number.isFinite(r.min+r.max))))
  assert.deepEqual(errors,[])
}finally{await browser.close()}
