// Run against the local editor. Capture the same BodyROM frames at the
// same lens and torso-relative camera with and without the solver.
import {chromium} from 'playwright-core'
import assert from 'node:assert/strict'
import {mkdir,writeFile} from 'node:fs/promises'
import {spawn} from 'node:child_process'
import {once} from 'node:events'
const browser=await chromium.launch({channel:'chrome'})
const page=await browser.newPage({viewport:{width:1460,height:1090},reducedMotion:'reduce'})
const out='output/playwright/breast-physics'
await mkdir(out,{recursive:true})
const errors=[]
page.on('pageerror',e=>errors.push(e.message))
try{
  await page.goto('http://127.0.0.1:5848/?qa=1&preset=asian&chest=breasts&focus=torso&view=threeQuarter')
  await page.waitForSelector('[data-ready=true]')
  await page.getByLabel('Show clothing',{exact:true}).check()
  const field=async (name,v)=>{
    const f=page.getByRole('spinbutton',{name:'Breast '+name+' value',exact:true})
    await f.fill(String(v));await f.press('Enter')
  }
  await field('size',28)
  const physics=page.getByLabel('Soft-body physics',{exact:true})
  assert.ok(await physics.isChecked())
  await field('firmness',42)
  await physics.uncheck()
  await page.screenshot({path:out+'/sculpt.png'})
  await physics.check()
  assert.equal(await page.getByLabel('Breast firmness value',{exact:true}).inputValue(),'42')
  await page.screenshot({path:out+'/settled.png'})
  await page.getByText('Preview motion',{exact:true}).click()
  await page.waitForFunction(()=>ultrahuman.motion.time>.15&&ultrahuman.motion.playing)
  await page.getByText('Stop motion',{exact:true}).click()
  assert.equal(await page.evaluate(()=>ultrahuman.motion.active),false)
  await page.locator('.top-save').click();await page.waitForFunction(()=>!ultrahuman.loading)
  await page.reload()
  await page.waitForSelector('[data-ready=true]')
  await page.getByRole('button',{name:'Breasts',exact:true}).click()
  assert.ok(await physics.isChecked())
  assert.equal(await page.getByLabel('Breast firmness value',{exact:true}).inputValue(),'42')
  assert.deepEqual(errors,[])
  console.log('Physics, settings, preview and reload passed')
  await page.evaluate(async()=>{
    const {loadClip}=await import('/src/motion/clip.js')
    const {animateIdentity}=await import('/src/motion/frame.js')
    const {calculate}=await import('/src/app/models.js')
    const app=window.ultrahuman,b=app.runtime.root,s=app.s,stage=app.stage
    if(!s.look.clothing)throw Error('Training outfit is required')
    const clip=await loadClip('BodyROM')
    const players=[false,true].map(enabled=>{
      const project=structuredClone(s)
      project.detail.breasts.physics.enabled=enabled
      const model=calculate(b,project)
      return animateIdentity(b,model,project,clip,{faceTrack:false})
    })
    const buffer=document.createElement('canvas')
    buffer.width=1280;buffer.height=720
    const g=buffer.getContext('2d')
    stage.renderer.setSize(800,900,false)
    stage.camera.aspect=800/900
    stage.camera.updateProjectionMatrix()
    const canvas=stage.renderer.domElement
    const k=b.jointNames.indexOf('spine_04')*3
    const focus=stage.orbit.target.clone(),eye=focus.clone().set(.9,.015,.41).normalize()
    const dist=1.13/(2*Math.tan(stage.camera.fov*Math.PI/360))
    window.sampleFrame=time=>{
      g.fillStyle='#21252e';g.fillRect(0,0,1280,720)
      players.forEach((player,i)=>{
        const m=player.pose(time)
        if(!i){focus.fromArray(m.joints,k);focus.y+=.055}
        stage.orbit.target.copy(focus)
        stage.camera.position.copy(focus).addScaledVector(eye,dist)
        stage.orbit.update()
        stage.update(m,s.look)
        const w=canvas.height*640/720
        g.drawImage(canvas,(canvas.width-w)/2,0,w,canvas.height,i*640,0,640,720)
        g.fillStyle='#fff';g.font='500 21px system-ui'
        g.fillText(i?'Soft-body physics':'Sculpt only',i*640+26,40)
      })
      g.fillStyle='#474e59';g.fillRect(639,0,2,720)
      return buffer.toDataURL('image/jpeg',.94).split(',')[1]
    }
  })
  const ff=spawn('ffmpeg',['-v','error','-y','-framerate','30','-f','image2pipe','-c:v','mjpeg','-i','-','-pix_fmt','yuv420p','-c:v','libx264','-crf','16','-movflags','+faststart',out+'/comparison.mp4'],{stdio:['pipe','inherit','inherit']})
  const done=once(ff,'exit')
  for(let j=0;j<150;j++){
    const bytes=Buffer.from(await page.evaluate(t=>sampleFrame(t),12+j/30),'base64')
    if(!ff.stdin.write(bytes))await once(ff.stdin,'drain')
    if([12,82,124].includes(j))await writeFile(out+'/frame-'+j+'.jpg',bytes)
  }
  ff.stdin.end()
  assert.equal((await done)[0],0)
  assert.deepEqual(errors,[])
  console.log('Comparison saved to '+out)
}finally{await browser.close()}
