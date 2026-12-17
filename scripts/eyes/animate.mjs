import {chromium} from 'playwright-core'
import assert from 'node:assert/strict'
import {mkdirSync} from 'node:fs'
const browser=await chromium.launch({channel:'chrome'})
const base=process.env.HUMANOIT_URL||'http://127.0.0.1:5848'
const dir='output/playwright/eyes/motion'
mkdirSync(dir,{recursive:true})
try{
  for(const face of [true,false]){
    const page=await browser.newPage({viewport:{width:1440,height:840}})
    const name=face?'studio':'main'
    const errors=[]
    page.on('pageerror',e=>{console.log(e.message);errors.push(e.message)})
    page.on('console',m=>{if(m.type()==='error')errors.push(m.text())})
    await page.goto(base+(face?'/face-lab.html?region=Eyes':'/editor.html?preset=asian&tab=Face&tool=Expression&focus=head&qa'))
    await page.waitForFunction(()=>!!(window.forma||window.faceStudio))
    const canvas=face?page.locator('.viewport canvas').first():page.locator('canvas').first()
    const mode=id=>page.locator('.eye-modes [data-id='+id+']').click()
    const wait=()=>page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))))
    const inspect=()=>page.evaluate(()=>{
      const e=window.forma,f=window.faceStudio
      const stage=(f||e).stage
      stage.render()
      const c=f?stage.canvas:stage.renderer.domElement
      let hash=0
      const s=c.toDataURL()
      for(let i=0;i<s.length;i++)hash=Math.imul(hash,31)+s.charCodeAt(i)|0
      return {hash,doc:JSON.stringify(f?f.document:e.snapshot()),undo:e?.undo.length}
    })
    await wait()
    const original=await inspect()
    await mode('idle')
    await wait()
    await page.screenshot({path:dir+'/'+name+'.png'})
    const stats=await page.evaluate(async()=>{
      const times=[]
      const gl=(window.faceStudio?.stage.canvas||window.forma.stage.renderer.domElement).getContext('webgl2')
      const debug=gl.getExtension('WEBGL_debug_renderer_info')
      const gpu=debug&&gl.getParameter(debug.UNMASKED_RENDERER_WEBGL)
      await new Promise(resolve=>{
        function sample(t){
          times.push(t)
          if(t-times[0]>3100)resolve()
          else requestAnimationFrame(sample)
        }
        requestAnimationFrame(sample)
      })
      const dt=times.slice(1).map((x,i)=>x-times[i]).sort((a,b)=>a-b)
      return {gpu,pixels:[gl.drawingBufferWidth,gl.drawingBufferHeight],dpr:devicePixelRatio,frames:times.length,median:dt[Math.floor(dt.length*.5)],p95:dt[Math.floor(dt.length*.95)]}
    })
    console.log(name,stats)
    const moved=await inspect()
    assert.deepEqual(errors,[])
    assert.equal(moved.doc,original.doc)
    assert.equal(moved.undo,original.undo)
    assert.notEqual(moved.hash,original.hash)
    await mode('follow')
    const r=await canvas.boundingBox()
    await page.mouse.move(r.x+r.width*.78,r.y+r.height*.29)
    await page.waitForTimeout(440)
    await page.screenshot({path:dir+'/'+name+'-follow.png'})
    await page.locator('.eye-toggle').click()
    await wait()
    const after=await inspect()
    console.log('Frame hashes',original.hash,moved.hash,after.hash)
    assert.equal(after.hash,original.hash)
    assert.equal(after.doc,original.doc)
    for(let i=0;i<3;i++){
      await page.locator('.eye-toggle').click()
      await wait()
      await mode('off')
    }
    assert.equal((await inspect()).hash,original.hash)
    assert.deepEqual(errors,[])
    await page.close()
  }
}finally{await browser.close()}
