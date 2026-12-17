// Browser transactions vs a separate, independently initialized body solver.
// Keep the state on each side of the comparison separate throughout each drag.
import assert from 'node:assert/strict'
import {mkdir,writeFile} from 'node:fs/promises'
import {chromium} from 'playwright-core'
import {rig} from './shape.mjs'
import {solveDesign} from '../../src/epic/design.js'
const root=process.env.HUMANOIT_URL||'http://127.0.0.1:5848/'
const out='output/qa/fat-'+new URL(root).port+'/'
await mkdir(out,{recursive:true})
const b=await rig()
const prior=solveDesign(b.native,b.presets,'neutral').raw
const browser=await chromium.launch({channel:'chrome',headless:true})
const page=await browser.newPage({viewport:{width:1460,height:1010},reducedMotion:'reduce'})
const errors=[],record=[]
page.on('pageerror',e=>errors.push(e.message))
page.on('console',m=>{if(m.type()==='error')errors.push(m.text())})
page.setDefaultTimeout(12000)
const ready=()=>page.waitForFunction(()=>window.forma&&!forma.loading&&document.documentElement.dataset.ready==='true',null,{timeout:60000})
const load=async query=>{await page.goto(root+'?qa=1&motion=off&tab=Body&tool=Params&'+query);await ready()}
const press=name=>page.getByRole('button',{name,exact:true}).click()
const control=id=>page.locator('.fields .param[data-control="'+id+'"] .track')
const fit=page.getByRole('group',{name:'Fat fit',exact:true})
const switchTo=name=>fit.getByRole('button',{name,exact:true}).click()
const read=()=>page.evaluate(()=>{
  const s=forma.s,m=forma.model
  return {raw:Array.from(m.raw),fit:Array.from(m.creatorValues),targets:s.targets,creator:s.ranges.creatorFit===true,
    visible:document.querySelector('.fat-fit [aria-pressed="true"]')?.textContent,
    fat:[forma.bounds[27].min,forma.bounds[27].max],waistMin:forma.bounds[4].min}
})
async function number(id,value){
  await control(id).click()
  await page.keyboard.insertText(String(value))
  await page.keyboard.press('Enter')
}
async function check(name,opts){
  const m=await read(),expected=b.native.evaluate(prior,m.targets,opts)
  const max=(a,b)=>Math.max(...a.map((x,i)=>Math.abs(x-b[i])))
  const error=max(m.raw,expected.raw),tape=max(m.fit,expected.values)
  record.push({name,...m,error,tape})
  console.log(name,JSON.stringify({targets:m.targets,fat:m.fit[27],waist:m.fit[4],thigh:m.fit[11],error,tape}))
  assert.equal(m.creator,true);assert.equal(m.visible,'Creator')
  assert.equal(error,0,'Raw controls for '+name);assert.equal(tape,0,'Measurements for '+name)
  return m
}
async function saveAndReload(){
  const before=await read()
  await page.locator('.top-save').click()
  await page.waitForFunction(()=>!forma.loading&&!!forma.saveId)
  await page.reload()
  await ready()
  assert.deepEqual(await read(),before)
}
try{
  await load('source=creator')
  assert.equal((await read()).visible,'Creator')
  await load('source=creator&fit=creator')
  await page.reload();await ready()
  const initial=await check('open',{solve:false})
  assert.deepEqual(initial.targets,{})
  await number(0,154)
  const height=await check('height',{follow:true})
  await control(27).press('Home')
  const low=await check('minimum',{follow:true})
  assert.equal(low.targets[27],low.fat[0]);assert(low.fit[4]<low.waistMin)
  await page.screenshot({path:out+'creator.jpg'})
  await switchTo('Stable')
  const stable=await read()
  assert.equal(stable.visible,'Stable');assert.equal(stable.creator,false)
  assert.deepEqual(stable.targets,low.targets);assert.deepEqual(stable.fat,low.fat)
  assert.notDeepEqual(stable.raw,low.raw)
  for(const k of [0,9,10,22,24,28,29])assert.ok(Math.abs(stable.fit[k]-height.fit[k])<.001)
  record.push({name:'stable',...stable})
  await page.screenshot({path:out+'stable.jpg'})
  await press('Undo (⌘Z)');await ready()
  assert.deepEqual(await read(),low)
  await press('Redo (⇧⌘Z)');await ready()
  assert.deepEqual(await read(),stable)
  await switchTo('Creator')
  await check('switch',{follow:false})
  await control(27).press('End')
  await check('maximum',{follow:true})
  await control(27).press('Home')
  await check('reverse',{follow:true})
  await press('Clear pins')
  const empty=await check('release',{follow:true,solve:true})
  assert.deepEqual(empty.targets,{})
  await saveAndReload()
  b.native.evaluate(prior,{}, {initial:empty.raw,solve:false})
  await number(0,154)
  await check('height on restored body',{follow:true})
  await control(27).press('Home')
  await check('minimum on restored body',{follow:true})
  await saveAndReload()
  await press('Body range tools')
  await press('Inspect target ranges')
  assert.match(await page.locator('.limits-status').textContent(),/Creator fat fit/)
  await press('Done')
  await load('preset=asian')
  const original=await read()
  assert.equal(original.visible,'Stable')
  await switchTo('Creator')
  const updated=await read()
  assert.deepEqual(updated.raw,original.raw)
  assert.deepEqual(updated.targets,original.targets)
  await page.setViewportSize({width:1180,height:790})
  await fit.scrollIntoViewIfNeeded()
  const fits=await fit.evaluate(el=>Array.from(el.querySelectorAll('button')).every(b=>b.scrollWidth<=b.clientWidth+1))
  assert.equal(fits,true)
  assert.deepEqual(errors,[])
  console.log('Creator and Stable switch, endpoints, release, saves and undo verified')
}finally{
  await writeFile(out+'transactions.json',JSON.stringify({record,errors},null,2))
  await page.screenshot({path:out+'last.jpg'}).catch(()=>{})
  await browser.close()
}
