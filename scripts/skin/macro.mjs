import {chromium} from 'playwright-core'
import assert from 'node:assert/strict'
import {mkdirSync} from 'node:fs'
const url=process.env.URL||'http://127.0.0.1:5848/'
const out='output/skin/'
mkdirSync(out,{recursive:true})
const browser=await chromium.launch({channel:'chrome'})
try{
 const page=await browser.newPage({viewport:{width:920,height:720},reducedMotion:'reduce'})
 const errors=[]
 page.on('pageerror',e=>errors.push(e.message))
 page.on('console',e=>{if(e.type()==='error'||e.text().includes('GL_INVALID')){console.error(e.text());errors.push(e.text())}})
 await page.goto(url+'lab.html')
 await page.waitForFunction(()=>window.review)
 await page.evaluate(async()=>{
   const {v,show,b}=window.review
   show('asian')
   const {anchor}=b
   let id=0,error=Infinity
   for(let i=0;i<anchor.length;i+=3){
     const d=Math.hypot(anchor[i]-.032,anchor[i+1]-1.582,anchor[i+2]-.107)
     if(d<error){id=i;error=d}
   }
   const {cameraTools}=await import('/src/studio/view.js')
   const view=cameraTools(v,document.querySelector('#view'))
   window.drawMacro=(distance,params={})=>{
     v.figure.surface.update({...v.look,...params})
     v.orbit.target.fromArray(v.model.positions,id)
     v.camera.position.set(.32,.02,.947).multiplyScalar(distance).add(v.orbit.target)
     v.orbit.update();v.render()
   }
 })
 for(const [key,distance,params] of [['macro',.16,{}],['mid',.34,{}],['macro-oil',.16,{skin:'#a1634b',skinOil:75,skinTexture:89,skinGloss:60}],['macro-matte',.14,{skinRoughness:72,skinTexture:87,skinFreckles:48}]]){
   await page.evaluate(args=>window.drawMacro(...args),[distance,params])
   await page.screenshot({path:out+key+(process.argv[2]||'')+'.png'})
 }
 assert.deepEqual(errors,[])
}finally{await browser.close()}
