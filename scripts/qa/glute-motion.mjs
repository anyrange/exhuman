// Run against the local editor. Capture the same BodyROM frames at the
// same lens and torso-relative camera with and without the solver.
import {chromium} from 'playwright-core'
import assert from 'node:assert/strict'
import {mkdir,writeFile} from 'node:fs/promises'
import {spawn} from 'node:child_process'
import {once} from 'node:events'
const browser=await chromium.launch({channel:'chrome'})
const page=await browser.newPage({viewport:{width:1460,height:1090},reducedMotion:'reduce'})
const out='output/playwright/glute-fit'
await mkdir(out,{recursive:true})
const errors=[]
page.on('pageerror',e=>errors.push(e.message))
try{
  await page.goto('http://127.0.0.1:5848/?qa=1&preset=asian&hips=glutes&focus=hips&view=back')
  await page.waitForSelector('[data-ready=true]')
  await page.evaluate(async()=>{
    const {loadClip}=await import('/src/motion/clip.js')
    const {animateIdentity}=await import('/src/motion/frame.js')
    const {calculate}=await import('/src/app/models.js')
    const app=window.ultrahuman,b=app.runtime.root,s=app.s,stage=app.stage
    if(!s.look.tailored||s.look.clothing)throw Error('Fitted base layer required')
    const clip=await loadClip('BodyROM')
    const players=[false,true].map(enabled=>{
      const project=structuredClone(s)
      project.detail.glutes.physics.enabled=enabled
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
    const k=b.jointNames.indexOf('pelvis')*3
    const focus=stage.orbit.target.clone(),eye=focus.clone().set(.36,.03,-1).normalize()
    const dist=.845/(2*Math.tan(stage.camera.fov*Math.PI/360))
    window.sampleFrame=time=>{
      g.fillStyle='#303945';g.fillRect(0,0,1280,720)
      players.forEach((player,i)=>{
        const m=player.pose(time)
        if(!i){focus.fromArray(m.joints,k);focus.y-=.025}
        stage.orbit.target.copy(focus)
        stage.camera.position.copy(focus).addScaledVector(eye,dist)
        stage.orbit.update()
        stage.update(m,s.look)
        const w=canvas.height*640/720
        g.drawImage(canvas,(canvas.width-w)/2,0,w,canvas.height,i*640,0,640,720)
        g.fillStyle='#fff';g.font='500 21px system-ui'
        g.fillText(i?'Glute physics on':'Glute physics off',i*640+26,40)
      })
      g.fillStyle='#474e59';g.fillRect(639,0,2,720)
      return buffer.toDataURL('image/jpeg',.94).split(',')[1]
    }
  })
  const ff=spawn('ffmpeg',['-v','error','-y','-framerate','30','-f','image2pipe','-c:v','mjpeg','-i','-','-pix_fmt','yuv420p','-c:v','libx264','-crf','16','-movflags','+faststart',out+'/motion.mp4'],{stdio:['pipe','inherit','inherit']})
  const done=once(ff,'exit')
  for(let j=0;j<150;j++){
    const bytes=Buffer.from(await page.evaluate(t=>sampleFrame(t),11+j/30),'base64')
    if(!ff.stdin.write(bytes))await once(ff.stdin,'drain')
    if([12,82,124].includes(j))await writeFile(out+'/frame-'+j+'.jpg',bytes)
  }
  ff.stdin.end()
  assert.equal((await done)[0],0)
  assert.deepEqual(errors,[])
  console.log('Comparison saved to '+out)
}finally{await browser.close()}
