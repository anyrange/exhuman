// Reproduce a fast drag and release before a preview frame is guaranteed.
import assert from 'node:assert/strict'
import {chromium} from 'playwright-core'

const browser=await chromium.launch({channel:'chrome'})
try{
  const page=await browser.newPage({viewport:{width:1550,height:972},reducedMotion:'reduce'})
  const errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  const url=new URL('?qa=1&preset=asian&tab=Body&tool=Params&dynamic=0&sculpt=off',
    process.env.HUMANOIT_URL||'http://127.0.0.1:5848/editor')
  await page.goto(url.href)
  await page.waitForFunction(()=>window.humanoit&&!humanoit.loading&&humanoit.model&&document.documentElement.dataset.ready==='true')
  const fat=page.getByRole('slider',{name:'Fat',exact:true})
  if(!await fat.isVisible())await page.getByText('Global',{exact:true}).click()
  await fat.scrollIntoViewIfNeeded()
  const read=()=>page.evaluate(()=>{
    const {model,s,undo}=humanoit,v=model.values
    return {pins:Object.keys(s.targets),fat:model.creatorValues[27],waist:v[4],bicep:v[17],
      elbow:v[18],forearm:v[25],history:undo.length,raw:Array.from(model.raw)}
  })
  const start=await read()
  assert.deepEqual(start.pins,[])
  const box=await fat.boundingBox(),x=box.x+box.width/2,y=box.y+box.height/2
  await page.mouse.move(x,y)
  await page.mouse.down()
  await page.mouse.move(x+box.width*1.2,y,{steps:1})
  await page.mouse.up()
  await page.waitForFunction(()=>!humanoit.pending&&humanoit.model.creatorValues[27]>2.74)
  const full=await read()
  assert.deepEqual(full.pins,['27'])
  assert.equal(full.history,start.history+1)
  for(const key of ['waist','bicep','elbow','forearm'])
    assert.ok(full[key]>start[key]+1,key+' stayed constrained on release')
  await page.getByRole('button',{name:'Reset Fat',exact:true}).click()
  const reset=await read()
  assert.deepEqual(reset.pins,[])
  assert.deepEqual(reset.raw,start.raw)
  assert.deepEqual(errors,[])
  console.log('Fresh Petite fast Fat drag, arm and waist growth, and exact reset passed')
}finally{await browser.close()}
