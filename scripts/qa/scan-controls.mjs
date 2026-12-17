import {chromium} from 'playwright-core'
import assert from 'node:assert/strict'
import {mkdir,readFile,writeFile} from 'node:fs/promises'
const port=process.env.PORT||5848,out='output/qa/custom-'+port+'/controls/'
await mkdir(out,{recursive:true})
const browser=await chromium.launch({channel:'chrome'})
const page=await browser.newPage({viewport:{width:1400,height:920},acceptDownloads:true})
const result={errors:[]}
page.on('pageerror',e=>{console.error(e);result.errors.push(e.message)})
page.on('console',m=>{if(m.type()==='error'){console.error(m.text());result.errors.push(m.text())}})
const dialog=page.locator('.custom-window')
const btn=name=>dialog.getByRole('button',{name,exact:true}),click=name=>btn(name).click()
const toggle=name=>dialog.locator('label.toggle').filter({hasText:name}).locator('.tlabel').click()
const value=label=>dialog.getByLabel(label,{exact:true})
const shot=id=>page.screenshot({path:out+id+'.jpg',quality:90})
const status=()=>page.locator('.scan-status').innerText()
async function settle(){
  await page.waitForFunction(()=>document.querySelector('.custom-window')?.getAttribute('aria-busy')!=='true')
  if(await page.locator('.scan-status.issue').count())throw Error(await status())
}
async function download(name,id){
  const action=page.waitForEvent('download');await click(name)
  const file=await action;await file.saveAs(out+id+'.json');return JSON.parse(await readFile(out+id+'.json','utf-8'))
}
async function setNumber(label,v){
  const n=value(label);await n.fill(String(v));await n.press('Enter')
}
try{
  await page.goto('http://127.0.0.1:'+port+'/?preset=asian&qa=1&motion=off&import=custom&example=1')
  await dialog.locator('.scan-num').first().waitFor();await settle()
  const initial=await page.evaluate(()=>JSON.stringify(forma.snapshot()))
  await click('Points')
  await toggle('Show all preset points');await shot('points')
  await toggle('Show all preset points')
  const ring=dialog.locator('.scan-dot.active')
  const box=await ring.boundingBox()
  const x=box.x+.5*box.width,y=box.y+.5*box.height
  await page.mouse.click(x,y)
  await value('X point in cm').waitFor()
  const start=+await value('X point in cm').inputValue()
  await page.mouse.move(x,y);await page.mouse.down();await page.mouse.move(x+10,y+2,{steps:6});await page.mouse.up()
  assert.notEqual(+await value('X point in cm').inputValue(),start)
  await click('Undo point')
  assert.equal(+await value('X point in cm').inputValue(),start)
  const pins=await download('Save points','pins')
  assert.equal(pins.keypoints.length,1);assert.equal(pins.keypoints[0].index,24088)
  await click('Clear all')
  assert.equal(await value('X point in cm').count(),0)
  const files=page.waitForEvent('filechooser');await click('Load points');await (await files).setFiles(out+'pins.json')
  await value('X point in cm').waitFor();assert.equal(+await value('X point in cm').inputValue(),start)
  await click('Frame point');await shot('framed');await click('Frame both meshes')
  await click('Input');await setNumber('Target height in cm',154)
  await click('Points')
  assert.ok(Math.abs(+await value('X point in cm').inputValue()-start*154/163.451)<.002)
  await click('Solve');await click('Manual');await setNumber('Body iterations',8)
  await value('Surface curve').selectOption('1')
  assert.equal(await value('Surface end').isEnabled(),true)
  await setNumber('Surface end',66);await shot('manual')
  await click('Run fit');await click('Stop');await settle()
  assert.match(await status(),/Stopped/)
  await click('Run fit');await settle()
  result.manual=(await download('Download fit report','manual')).diagnostics
  assert.equal(result.manual.keypoints,1)
  assert.equal(result.manual.autoSolve,false)
  assert.equal(result.manual.refined,false)
  await click('Solve');await click('Face')
  assert.equal(await btn('Apply fit').isDisabled(),true)
  assert.equal(await btn('Refine vertices').isDisabled(),true)
  await click('Automatic');await click('Run fit');await settle()
  const first=result.first=(await download('Download fit report','face')).diagnostics
  assert.equal(first.face.regions,22)
  await click('Refine vertices');await settle()
  result.second=(await download('Download fit report','refined')).diagnostics
  assert.equal(result.second.faceRetained,true)
  await click('Input');await click('Mesh parts')
  await click('Solve');assert.equal(await value('Fit the face').count(),0)
  await click('Cancel')
  assert.equal(await page.evaluate(()=>JSON.stringify(forma.snapshot())),initial)
  assert.deepEqual(result.errors,[])
  console.log('PASS · landmark click, drag, undo, import/export, camera, scaling, cancellation, manual, fitted face, separate refinement')
}catch(e){
  await shot('failure');if(await dialog.count())console.error(await status());throw e
}finally{
  await writeFile(out+'report.json',JSON.stringify(result,null,2));await browser.close()
}
