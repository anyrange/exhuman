import assert from 'node:assert/strict'
import {chromium} from 'playwright-core'
import {mkdir,writeFile} from 'node:fs/promises'
const out='output/playwright/glute-fit'
await mkdir(out,{recursive:true})
const browser=await chromium.launch({channel:'chrome'})
try {
  const page=await browser.newPage({viewport:{width:1260,height:920}})
  const errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  page.on('console',m=>{if(m.type()==='error') console.error(m.text().slice(0,500))})
  await page.goto('http://127.0.0.1:5848/?qa=1&preset=asian&tab=Body&tool=Params&hips=glutes&focus=hips&view=back')
  await page.waitForSelector('[data-ready=true]')
  await page.screenshot({path:out+'/ui.png'})
  assert.equal(await page.evaluate(()=>ultrahuman.view.name()),'Back')
  const data=await page.evaluate(async()=>{
    const s=structuredClone(ultrahuman.s)
    const {calculate}=await import('/src/app/models.js')
    const {stage,runtime}=window.ultrahuman
    const b=runtime.root
    const canvas=document.createElement('canvas'),g=canvas.getContext('2d')
    const w=396,h=446
    canvas.width=3*w;canvas.height=h
    const {camera,orbit,renderer}=stage
    renderer.setSize(w*2,h*2,false)
    camera.aspect=w/h
    camera.fov=9;camera.updateProjectionMatrix()
    const dist=.608/(2*Math.tan(camera.fov*Math.PI/360))
    const m=calculate(b,s)
    g.fillStyle='#73716c';g.fillRect(0,0,canvas.width,canvas.height)
    for(let j=0;j<3;j++){
      const yaw=[Math.PI,2.38,Math.PI/2][j]
      orbit.target.set(0,.918,.005)
      const eye=orbit.target.clone().set(Math.sin(yaw),0,Math.cos(yaw))
      camera.position.copy(orbit.target).addScaledVector(eye,dist)
      orbit.update()
      stage.update(m,s.look)
      stage.render()
      g.drawImage(renderer.domElement,w*j,0,w,h)
    }
    return {png:canvas.toDataURL().split(',')[1],values:m.values.slice(0,12),detail:s.detail}
  })
  console.log(data.values.slice(0,9))
  await writeFile(out+'/'+(process.argv[2]||'fit')+'.png',Buffer.from(data.png,'base64'))
  const comparison=await page.evaluate(async()=>{
    const {calculate,project}=await import('/src/app/models.js')
    const {stage,runtime,s}=window.ultrahuman
    const {camera,orbit,renderer}=stage
    const canvas=document.createElement('canvas'),g=canvas.getContext('2d')
    const w=396,h=446
    canvas.width=3*w;canvas.height=h+44
    g.fillStyle='#252d38';g.fillRect(0,0,canvas.width,canvas.height)
    g.fillStyle='#73716c';g.fillRect(0,44,canvas.width,h)
    const before=project('asian')
    before.pose='asianReference'
    const cases=[before,{...s,look:before.look},s]
    for(const [i,state] of cases.entries()){
      const model=calculate(runtime.root,state)
      orbit.target.set(0,.918,.005)
      camera.position.set(0,.918,.005-.304/Math.tan(camera.fov*Math.PI/360))
      orbit.update();stage.update(model,state.look);stage.render()
      g.drawImage(renderer.domElement,i*w,44,w,h)
      g.font='500 17px system-ui'
      g.fillStyle=i?'#9fe4cb':'white'
      g.fillText(['Original Asian','Fitted Asian · original base layer','Fitted Asian · tailored base layer'][i],w*i+20,28)
      if(i){g.fillStyle='#252d38';g.fillRect(w*i-1,44,2,h)}
    }
    return canvas.toDataURL().split(',')[1]
  })
  await writeFile(out+'/comparison.png',Buffer.from(comparison,'base64'))
  // A refresh before saving keeps the linked preset.
  await page.reload()
  await page.waitForSelector('[data-ready=true]')
  assert.deepEqual(await page.evaluate(()=>ultrahuman.s.detail),data.detail)
  await page.getByRole('button',{name:'Glutes',exact:true}).click()
  const region=page.locator('[data-region=glutes]')
  const physics=region.getByRole('checkbox',{name:'Glute physics'})
  assert.ok(await physics.isChecked())
  assert.equal(await page.getByLabel('Glute lower arc value',{exact:true}).inputValue(),'57')
  await region.getByRole('button',{name:'Left',exact:true}).click()
  const input=page.getByLabel('Glute lower arc value',{exact:true})
  await input.fill('45');await input.press('Enter')
  await physics.uncheck()
  await page.waitForFunction(()=>ultrahuman.s.detail.glutes.physics.enabled===false)
  await physics.check()
  await region.getByText('Preview hip motion',{exact:true}).click()
  await page.waitForFunction(()=>ultrahuman.motion.playing&&ultrahuman.motion.time>.1)
  await region.getByText('Stop hip motion',{exact:true}).click()
  await page.locator('.top-save').click();await page.waitForFunction(()=>!ultrahuman.loading)
  await page.reload()
  await page.waitForSelector('[data-ready=true]')
  await page.getByRole('button',{name:'Glutes',exact:true}).click()
  assert.ok(await physics.isChecked())
  const state=await page.evaluate(()=>ultrahuman.s.detail)
  assert.equal(state.glutes.left.turn,45)
  assert.equal(state.glutes.right.turn,57)
  assert.deepEqual(state.breasts,data.detail.breasts)
  assert.deepEqual(errors,[])
  console.log('Editor passed unilateral edit, toggle, playback, stop and reload')
}finally{await browser.close()}
