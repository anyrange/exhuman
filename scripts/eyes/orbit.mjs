import {chromium} from 'playwright-core'
import {spawn} from 'node:child_process'
import {once} from 'node:events'
import {mkdirSync} from 'node:fs'

const dir='output/playwright/eyes'
mkdirSync(dir,{recursive:true})
const browser=await chromium.launch({channel:'chrome'})
const video=spawn('ffmpeg',['-loglevel','error','-y','-f','image2pipe','-framerate','30','-i','pipe:0','-vf','pad=ceil(iw/2)*2:ceil(ih/2)*2','-c:v','libx264','-crf','15','-pix_fmt','yuv420p','-movflags','+faststart',dir+'/orbit.mp4'],{stdio:['pipe','inherit','inherit']})
const completion=once(video,'exit')
try{
  const page=await browser.newPage({viewport:{width:1620,height:765}})
  page.on('pageerror',console.error)
  await page.goto((process.env.HUMANOIT_URL||'http://127.0.0.1:5848')+'/face-lab.html')
  await page.waitForFunction(()=>!!window.faceStudio)
  for(let i=0;i<240;i++){
    const png=await page.evaluate(i=>{
      const {stage,document:doc}=window.faceStudio
      const frame=i%120,theta=frame*Math.PI/60
      const yaw=.2+.48*Math.sin(theta)
      if(!frame){
        if(i>=120){
          doc.head.preset='ue:Aera'
          Object.assign(doc.look,{eyeColor:'#507f86',eyePupil:28,eyeRing:71})
        }
        stage.fit(doc)
      }
      // Keep the orbit centred on the same cornea throughout each shot.
      Object.assign(stage.view,{height:27,x:52*Math.sin(yaw)-32*Math.cos(yaw),y:i<120?-10:-3,yaw})
      stage.render()
      return stage.canvas.toDataURL()
    },i)
    if(!video.stdin.write(Buffer.from(png.split(',')[1],'base64')))await once(video.stdin,'drain')
  }
}finally{video.stdin.end();await browser.close()}
if((await completion)[0]!==0)throw Error('ffmpeg failed')
