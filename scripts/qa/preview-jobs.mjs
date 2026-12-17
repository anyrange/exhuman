// Real workers, isolated storage. Count starts as well as checking playback:
// a second worker restoring the same loop from disk would hide a regression.
import {chromium} from 'playwright-core'
import assert from 'node:assert/strict'
const browser=await chromium.launch({channel:'chrome'})
try{
  const page=await browser.newPage({viewport:{width:1260,height:820},reducedMotion:'no-preference'})
  page.setDefaultTimeout(180000)
  const errors=[]
  page.on('pageerror',e=>{errors.push(e.message);console.error(e.message)})
  page.on('console',m=>{if(m.type()==='error'||m.type()==='warning'&&m.text().includes('preview'))console.log(m.text().slice(0,250))})
  await page.addInitScript(()=>{
    window.bakes=[]
    window.Worker=class extends Worker{
      constructor(url,options){
        super(url,options)
        if(!String(url).includes('preview-worker'))return
        const job={ready:false,terminated:false}
        bakes.push(job)
        this.addEventListener('message',({data})=>{
          if(data.ready)Object.assign(job,{ready:true,restored:data.restored})
          if(data.error)job.error=data.error
          if(data.progress!=null)job.progress=data.progress
        })
        this.terminate=()=>{job.terminated=true;super.terminate()}
      }
    }
  })
  const state=()=>page.evaluate(()=>({jobs:bakes,tab:forma.tab,id:forma.motion.id,playing:forma.motion.playing,time:forma.motion.time}))
  const ready=()=>page.waitForFunction(()=>window.forma&&!forma.loading)
  const playing=id=>page.waitForFunction(id=>forma.motion.id===id&&forma.motion.playing&&!forma.motion.baking&&!!forma.stage.model.preview,id)
  const button=name=>page.getByRole('button',{name,exact:true})
  const body=()=>page.locator('nav').getByRole('button',{name:'Body',exact:true}).click()
  const clip=()=>page.locator('[data-clip="HappyB"]').click()
  await page.goto('http://127.0.0.1:'+(process.env.PORT||5848)+'/?qa=1&preset=asian')
  await ready()
  const toggle=button('Dynamic')
  await toggle.click()
  await playing('standard')
  console.log('Initial loop',await state())
  await button('Animation').click()
  await clip()
  await page.waitForFunction(()=>bakes[1]?.progress!=null&&!bakes[1].ready)
  await body()
  await playing('standard')
  const returned=await state()
  console.log('Back while clip bakes',returned)
  assert.equal(returned.jobs.length,2)
  assert.ok(returned.jobs.every(job=>!job.terminated))
  await page.waitForFunction(()=>bakes[1].ready)
  const completed=await state()
  assert.ok(completed.id==='standard'&&completed.playing&&completed.time!==returned.time)
  assert.equal(await page.locator('.dynamic-progress').count(),0)
  await button('Animation').click()
  await clip()
  await playing('HappyB')
  console.log('Rejoined completed take',await state())
  await body()
  await playing('standard')
  await toggle.click()
  await toggle.click()
  await playing('standard')
  assert.equal((await state()).jobs.length,2)
  await page.reload()
  await ready()
  await playing('standard')
  const restored=await state()
  console.log('After reload',restored)
  assert.equal(restored.jobs[0].restored,true)
  await toggle.click({modifiers:['Shift']})
  await page.waitForFunction(()=>bakes[1]?.ready&&!forma.motion.baking)
  const fresh=await state()
  assert.equal(fresh.jobs[1].restored,false)
  assert.ok(fresh.playing)
  assert.deepEqual(errors,[])
  console.log('Explicit rebuild',fresh)
}finally{await browser.close()}
