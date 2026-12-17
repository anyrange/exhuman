// Render the preset, settled shape and two edits with a fixed lens, camera
// and base layer. Run with the editor's dev server on port 5848.
import {chromium} from 'playwright-core'
import {mkdir,readFile,writeFile} from 'node:fs/promises'
const out='output/playwright/breast-profile'
await mkdir(out,{recursive:true})
const browser=await chromium.launch({channel:'chrome'})
try {
  const page=await browser.newPage({viewport:{width:1150,height:960}})
  page.on('pageerror',e=>console.error(e))
  await page.goto('http://127.0.0.1:5848/?qa=1&preset=asian&chest=breasts&focus=torso&view=left')
  await page.waitForSelector('[data-ready=true]')
  const png=await page.evaluate(async preset=>{
    const {calculate,project}=await import('/src/app/models.js')
    const {stage,runtime}=window.ultrahuman
    const b=runtime.root,s=project(preset)
    s.pose='asianReference'
    s.look.clothing=false
    const canvas=document.createElement('canvas')
    const w=320,h=340
    canvas.width=4*w;canvas.height=h*2
    const g=canvas.getContext('2d')
    const {camera,orbit,renderer}=stage
    renderer.setSize(w*2,h*2,false)
    camera.aspect=w/h
    camera.updateProjectionMatrix()
    const dist=.29/(2*Math.tan(camera.fov*Math.PI/360))
    const base=calculate(b,s).positions
    const y=base[b.contours[2].vertex[0]*3+1]+.023
    const variations=[null,{},{size:30},{size:30,roundness:60,lift:10}]
    variations.forEach((edit,i)=>{
      if(edit)s.detail.breasts={left:edit,right:edit,physics:{}}
      const m=calculate(b,s)
      for(let j=0;j<2;j++){
        orbit.target.set(.055,y,j ? .059 : .061)
        const eye=orbit.target.clone().set(1,.02,j ? .91 : .025).normalize()
        camera.position.copy(orbit.target).addScaledVector(eye,dist)
        orbit.update()
        stage.update(m,s.look)
        stage.render()
        g.drawImage(renderer.domElement,w*i,h*j,w,h)
      }
    })
    return canvas.toDataURL().split(',')[1]
  },process.argv[3]||'asian')
  await writeFile(out+'/'+(process.argv[2]||'profiles')+'.png',Buffer.from(png,'base64'))
  if(process.argv[2]==='after'&&!process.argv[3]){
    const before=await readFile(out+'/before.png','base64')
    const comparison=await page.evaluate(async images=>{
      const canvas=document.createElement('canvas')
      const g=canvas.getContext('2d')
      canvas.width=1280;canvas.height=736
      g.fillStyle='#293340';g.fillRect(0,0,1280,736)
      g.font='500 18px system-ui'
      for(let i=0;i<2;i++){
        const sheet=new Image()
        sheet.src='data:image/png;base64,'+images[i]
        await sheet.decode()
        for(let j=0;j<2;j++){
          const x=320*(2*j+i)
          g.drawImage(sheet,640*j,0,320,680,x,56,320,680)
          g.fillStyle='#19202b';g.fillRect(x,0,320,56)
          g.fillStyle=i?'#96e2c3':'#efeff4'
          g.fillText((i?'After':'Before')+(j?'   /   Size +30%, physics on':'   /   Preset, physics off'),x+18,35)
        }
      }
      g.fillStyle='#19202b'
      for(const x of [320,640,960])g.fillRect(x-1,56,2,680)
      g.fillRect(0,395,1280,2)
      return canvas.toDataURL().split(',')[1]
    },[before,png])
    await writeFile(out+'/comparison.png',Buffer.from(comparison,'base64'))
  }
} finally {await browser.close()}
