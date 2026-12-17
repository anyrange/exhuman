import {chromium} from 'playwright-core'
const browser=await chromium.launch({channel:'chrome'})
try{
  const page=await browser.newPage({viewport:{width:1440,height:840}})
  await page.goto((process.env.HUMANOIT_URL||'http://127.0.0.1:5848')+'/editor.html?preset=asian&tab=Face&tool=Expression&focus=head&qa')
  await page.waitForFunction(()=>!!window.forma)
  console.log(await page.evaluate(async()=>{
    const {stage,s}=window.forma
    const {figure,renderer}=stage
    const {eyeMotion}=await import('/src/portrait/eye-motion.js')
    const step=eyeMotion(188)
    const costs=[]
    for(let i=-20;i<150;i++){
      const t=performance.now()
      figure.animateEyes(step(1/60),s.head)
      if(i>=0)costs.push(performance.now()-t)
    }
    function stats(values){
      values.sort((a,b)=>a-b)
      return [values[75],values[142]]
    }
    const initial={...renderer.info.memory}
    for(let i=0;i<5;i++){
      for(const sample of [step(.05),null]){
        figure.animateEyes(sample,s.head)
        stage.render()
      }
    }
    return {cost:stats(costs),initial,end:renderer.info.memory}
  }))
}finally{await browser.close()}
