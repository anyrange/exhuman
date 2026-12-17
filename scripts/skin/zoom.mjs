import {chromium} from 'playwright-core'
import {writeFileSync,mkdirSync} from 'node:fs'
import assert from 'node:assert/strict'
const url=process.env.URL||'http://127.0.0.1:5848/'
mkdirSync('output/skin',{recursive:true})
const browser=await chromium.launch({channel:'chrome'})
try{
 const page=await browser.newPage({viewport:{width:900,height:900}})
 const errors=[]
 page.on('console',e=>{if(e.type()==='error'||e.text().includes('GL_INVALID'))errors.push(e.text())})
 page.on('pageerror',e=>errors.push(e.message))
 await page.goto(url+'lab.html')
 await page.waitForFunction(()=>window.review)
 const data=await page.evaluate(async()=>{
   const {v,show}=window.review
   show('asian')
   const {cameraTools}=await import('/src/studio/view.js')
   const {inspectCheek}=await import('/src/skin/focus.js')
   const {views}=await import('/src/skin/parameters.js')
   const view=cameraTools(v,document.querySelector('#view'))
   const {renderer,figure,orbit,camera}=v
   const gl=renderer.getContext(),uniforms=figure.surface.uniforms
   const memory=()=>({...renderer.info.memory,programs:renderer.info.programs.length})
   inspectCheek(v,view)
   const dir=camera.position.clone().sub(orbit.target).normalize()
   const zoom=[]
   uniforms.skinLight.value.z=views.indexOf('Detail fade')
   for(const size of [900,450]){
     renderer.setSize(size,size)
     for(const metres of [.17,.4,.9,1.4,1.8,2.2,2.8,3.6,6]){
       camera.position.copy(orbit.target).addScaledVector(dir,metres)
       orbit.update();v.render()
       const pixels=new Uint8Array(6*6*4)
       gl.readPixels(size/2-3,size/2-3,6,6,gl.RGBA,gl.UNSIGNED_BYTE,pixels)
       let level=0
       for(let i=0;i<pixels.length;i+=4)level+=(pixels[i]/255)**2.2
       zoom.push({size,metres,level:+(level/36).toFixed(3)})
     }
   }
   uniforms.skinLight.value.z=0
   renderer.setSize(900,900)
   const cycles=[]
   for(let i=0;i<4;i++){
     await v.compare(v.model,{...v.look,skin:'#714335'},'Check')
     const shared=v.reference.figure.surface.uniforms.skinMicro.value===uniforms.skinMicro.value
     const during=memory()
     v.clearComparison();v.frame()
     cycles.push({shared,during,after:memory()})
   }
   view.dispose()
   return {zoom,cycles}
 })
 console.log(data.zoom,JSON.stringify(data.cycles))
 writeFileSync('output/skin/zoom.json',JSON.stringify(data,null,2))
 for(const size of [900,450]){
   const rows=data.zoom.filter(r=>r.size===size)
   assert.ok(rows[0].level>.95&&rows.at(-1).level<.02)
   assert.ok(rows.some(r=>r.level>.1&&r.level<.95))
   assert.ok(rows.slice(1).every((r,i)=>r.level<=rows[i].level+.01))
 }
 assert.ok(data.cycles.every(row=>row.shared))
 assert.deepEqual(data.cycles[1].after,data.cycles.at(-1).after)
 assert.deepEqual(errors,[])
}finally{await browser.close()}
