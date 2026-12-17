import {chromium} from 'playwright-core'
import {mkdir,writeFile,readFile} from 'node:fs/promises'
import assert from 'node:assert/strict'
const port=process.env.PORT??'5848'
const url='http://127.0.0.1:'+port+'/?qa=1&motion=off&preset=asian&tab=Hands&tool=Measure'
const out='output/qa/digits-'+port+'/'
await mkdir(out,{recursive:true})
const result={errors:[]}
const browser=await chromium.launch({channel:'chrome'})
const p=await browser.newPage({viewport:{width:1440,height:962},reducedMotion:'reduce',acceptDownloads:true})
p.setDefaultTimeout(15000)
p.on('pageerror',e=>{console.error(e);result.errors.push(e.message)})
p.on('console',m=>{if(m.type()==='error'){console.error(m.text());result.errors.push(m.text())}})
const ready=()=>p.waitForFunction(()=>window.forma?.model?.restPositions&&document.documentElement.dataset.ready==='true'&&!forma.loading)
const btn=(name,parent=p)=>parent.getByRole('button',{name,exact:true}),click=(name,parent)=>btn(name,parent).click()
const tools=p.locator('.tool-panel')
const value=id=>p.locator('input[data-measure="'+id+'"]')
const read=id=>value(id).inputValue().then(Number)
const set=async(id,x)=>{
  const field=value(id)
  await field.fill(String(x));await field.press('Enter');await ready()
  return read(id)
}
const shot=id=>p.screenshot({path:out+id+'.jpg',quality:90})
const actual=()=>p.evaluate(()=>({digits:forma.s.digits,pose:forma.s.pose,undo:forma.undo.length,redo:forma.redo.length,
  viewport:forma.view.save(forma.crop,forma.side),guide:document.querySelector('.overlay .digit-path')?.getAttribute('d')}))
try{
  await p.goto(url);await ready()
  await p.locator('.digit-measure').waitFor()
  const initial=result.initial=await actual();assert.ok(initial.guide)
  const middle=await read('middleLength')
  assert.ok(middle>80&&middle<100)
  assert.ok(Math.abs(await set('middleLength',85)-85)<.02)
  result.mirrored=await actual();assert.equal(result.mirrored.undo,1)
  await click('Undo (⌘Z)');await ready();assert.equal(await read('middleLength'),middle)
  await click('Redo (⇧⌘Z)');await ready();assert.ok(Math.abs(await read('middleLength')-85)<.02)
  await click('Right',tools);await ready()
  const left=await read('indexWidth')
  assert.ok(Math.abs(await set('indexWidth',left-.6)-(left-.6))<.02)
  await click('Left',tools);assert.ok(Math.abs(await read('indexWidth')-left)<.02)
  await shot('hands')
  await click('Both hands',tools);assert.equal((await actual()).viewport.crop,'handPair')
  await click('Pose',tools);await click('Fist',tools);await click('Measure',tools)
  assert.ok(Math.abs(await read('middleLength')-85)<.02)
  assert.notEqual((await actual()).guide,result.mirrored.guide)
  await click('Feet',p.locator('nav'));await click('Measure',tools);await click('Mirrored',tools)
  assert.equal(await p.locator('.overlay .digit-path').count(),2)
  const f=await read('bigtoeDepth')
  assert.ok(Math.abs(await set('bigtoeDepth',f+.6)-f-.6)<.02)
  await shot('feet')
  await click('Detail',tools);await shot('detail')
  await click('Right',tools)
  const old=await read('littletoeWidth'),limit=await set('littletoeWidth',55)
  assert.ok(limit>old&&limit<55)
  const pending=p.waitForEvent('download');await click('Save CSV',tools)
  const file=await pending
  await file.saveAs(out+'measurements.csv')
  const csv=await readFile(out+'measurements.csv','utf8')
  assert.equal(csv.trim().split(/\r?\n/).length,123)
  const save=result.saved=await actual()
  await p.locator('.top-save').click();await p.waitForFunction(()=>!ultrahuman.loading)
  await p.reload();await ready()
  assert.deepEqual((await actual()).digits,save.digits)
  assert.deepEqual(result.errors,[])
  console.log('PASS · Chrome, both sides, measurements, pose, undo, redo, range, reload, CSV')
}catch(e){await shot('failure');throw e}
finally{await writeFile(out+'report.json',JSON.stringify(result,null,2));await browser.close()}
