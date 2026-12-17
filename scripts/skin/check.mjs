import {chromium} from 'playwright-core'
import {mkdirSync,writeFileSync} from 'node:fs'
const url=process.env.URL||'http://127.0.0.1:5848/'
const id=process.argv[2]||'after'
const out='output/skin/'
mkdirSync(out,{recursive:true})
const browser=await chromium.launch({channel:'chrome'})
try{
 const page=await browser.newPage({viewport:{width:900,height:900}})
 const errors=[]
 page.on('pageerror',e=>errors.push(e.message))
 page.on('console',e=>{if(e.type()==='error'||e.text().includes('GL_INVALID'))errors.push(e.text())})
 await page.goto(url+'lab.html')
 await page.waitForFunction(()=>window.review)
 const perf=await page.evaluate(async()=>{
   const {v,show}=window.review
   show('asian')
   const {orbit,camera,renderer,figure}=v
   const {cameraTools}=await import('/src/studio/view.js')
   cameraTools(v,document.querySelector('#view')).focus('head','front',false)
   const gl=renderer.getContext(), ext=gl.getExtension('WEBGL_debug_renderer_info')
   const frames=[]
   let last=performance.now()
   for(let i=0;i<72;i++){
     await new Promise(requestAnimationFrame)
     const t=performance.now()
     if(i>11)frames.push(t-last)
     last=t
     figure.surface.update({...v.look,skinRoughness:52+Math.round(12*Math.sin(i*.3))})
     v.render()
   }
   frames.sort((a,b)=>a-b)
   figure.surface.update(v.look);v.render()
   return {renderer:ext&&gl.getParameter(ext.UNMASKED_RENDERER_WEBGL),dpr:devicePixelRatio,p50:frames[30],p95:frames[56],...renderer.info.memory,...renderer.info.render,programs:renderer.info.programs.length}
 })
 console.log(perf)
 writeFileSync(out+id+'.json',JSON.stringify(perf,null,2))
 await page.screenshot({path:out+id+'.png'})
 if(errors.length)throw Error(errors.join('\n'))
}finally{await browser.close()}
