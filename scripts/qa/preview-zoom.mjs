// Run against npm run dev or set HUMANOIT_URL to a preview server.
import {chromium} from 'playwright-core'
import assert from 'node:assert/strict'

const browser=await chromium.launch({channel:'chrome'})
try{
  const page=await browser.newPage({viewport:{width:1440,height:900},reducedMotion:'reduce'})
  const errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  page.on('console',m=>{if(m.type()==='error')errors.push(m.text())})
  await page.goto(new URL('editor.html?qa=1',process.env.HUMANOIT_URL||'http://127.0.0.1:5848/').href)
  await page.waitForFunction(()=>window.forma&&!forma.loading&&document.documentElement.dataset.ready==='true')
  const box=await page.evaluate(()=>forma.stage.renderer.domElement.getBoundingClientRect().toJSON())
  await page.mouse.move(box.x+box.width*.4,box.y+box.height*.45)
  for(const settings of [null,{near:.001,far:0},{near:1,far:8000},{ortho:true}]){
    if(settings)await page.evaluate(s=>{
      forma.stage.setOptics({...forma.s.camera,...s})
      forma.stage.setProjection(!!s.ortho)
    },settings)
    for(const delta of [-120,120]){
      const before=await page.evaluate(()=>forma.stage.orbit.getDistance())
      await page.mouse.wheel(0,delta)
      await page.waitForFunction(d=>forma.stage.orbit.getDistance()!==d,before,{timeout:5000})
      const after=await page.evaluate(()=>forma.stage.orbit.getDistance())
      assert(Number.isFinite(after)&&Math.sign(after-before)===Math.sign(delta),
        'Wheel zoom should move the camera in the requested direction, got '+after)
      assert.equal(await page.locator('.ruler .ticks').count(),1)
      assert.equal(await page.locator('.pg-nav-axis').count(),6)
      assert.deepEqual(errors,[])
    }
  }
  await page.getByRole('button',{name:'Eyes',exact:true}).click()
  await page.getByRole('button',{name:'Creator',exact:true}).click()
  await page.getByRole('button',{name:'Iris006'}).click()
  await page.waitForFunction(()=>!humanoit.loading&&!document.querySelector('#app').inert)
  await page.evaluate(()=>{
    const {stage,view}=humanoit
    stage.setProjection(false)
    view.zoom(16.75*stage.orbit.getDistance()/stage.baseDistance,false)
    window.panTargets=[]
    stage.onRender.add(()=>panTargets.push(stage.orbit.target.toArray()))
  })
  const x=box.x+box.width/2,y=box.y+box.height/2
  await page.mouse.move(x,y)
  await page.mouse.down()
  for(const dx of [1,2,1,0,32]){
    await page.evaluate(()=>panTargets.length=0)
    await page.mouse.move(x+dx,y)
    const {targets,target}=await page.evaluate(()=>({targets:panTargets,target:humanoit.stage.orbit.target.toArray()}))
    assert.deepEqual(targets,[target],'Each pan should draw the new camera target once, even at 1675% zoom')
  }
  await page.mouse.up()
  assert.deepEqual(errors,[])
  console.log('Preview zoom and close-up panning passed')
}finally{await browser.close()}
