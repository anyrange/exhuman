import {chromium} from 'playwright-core'
import {spawn} from 'node:child_process'
import {once} from 'node:events'
import {mkdirSync,writeFileSync} from 'node:fs'
const dir='output/playwright/eyes/motion'
mkdirSync(dir,{recursive:true})
const browser=await chromium.launch({channel:'chrome'})
const ffmpeg=spawn('ffmpeg',['-loglevel','error','-y','-f','image2pipe','-framerate','30','-i','pipe:0','-c:v','libx264','-vf','pad=ceil(iw/2)*2:ceil(ih/2)*2','-pix_fmt','yuv420p','-crf','15','-movflags','+faststart',dir+'/eyes.mp4'],{stdio:['pipe','inherit','inherit']})
const done=once(ffmpeg,'exit')
try{
  const page=await browser.newPage({viewport:{width:1660,height:724}})
  const errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  await page.goto((process.env.HUMANOIT_URL||'http://127.0.0.1:5848')+'/face-lab.html?region=Eyes')
  await page.waitForFunction(()=>!!window.faceStudio)
  await page.evaluate(async()=>{
    const {eyeMotion}=await import('/src/portrait/eye-motion.js')
    const {stage,document:doc}=window.faceStudio
    const step=eyeMotion(188)
    Object.assign(stage.view,{height:59,y:-12,x:0})
    Object.assign(doc.look,{eyeColor:'#795031',eyeVeins:37,eyeVesselReach:70})
    stage.fit(doc)
    window.captureEyes=()=>{
      stage.animateEyes(step(1/30))
      stage.render()
      return stage.canvas.toDataURL()
    }
  })
  for(let i=0;i<240;i++){
    const uri=await page.evaluate(()=>window.captureEyes())
    if(errors.length)throw Error(errors.join('\n'))
    const png=Buffer.from(uri.split(',')[1],'base64')
    if([0,26,67,68,73,116,220].includes(i))writeFileSync(dir+'/frame-'+i+'.png',png)
    if(!ffmpeg.stdin.write(png))await once(ffmpeg.stdin,'drain')
  }
}finally{ffmpeg.stdin.end();await browser.close()}
if((await done)[0]!==0)throw Error('ffmpeg failed')
