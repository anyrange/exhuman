// End-to-end check that preview-only edits cannot change body pins.
import assert from 'node:assert/strict'
import {chromium} from 'playwright-core'
import {mkdir,writeFile} from 'node:fs/promises'
const port=process.env.PORT||5848
const out='output/qa/blend-restore-'+port+'/'
await mkdir(out,{recursive:true})
const browser=await chromium.launch({channel:'chrome'})
const page=await browser.newPage({viewport:{width:1540,height:1000},reducedMotion:'reduce'})
page.setDefaultTimeout(16000)
const result={states:[],errors:[]}
page.on('pageerror',e=>{console.log(e.message);result.errors.push(e.message)})
page.on('console',m=>{if(m.type()==='error')result.errors.push(m.text())})
const ready=()=>page.waitForFunction(()=>window.forma&&document.documentElement.dataset.ready==='true'&&!forma.loading,null,{timeout:48000})
const click=async name=>{await page.getByRole('button',{name,exact:true}).click();await ready()}
const edit=async (id,v)=>{
  const f=typeof id==='number'?page.locator('.fields .param[data-control="'+id+'"] .track'):page.locator('.track[aria-label="'+id+'"]')
  await f.click();await page.keyboard.insertText(String(v));await page.keyboard.press('Enter')
  await ready()
}
async function show(label,initial){
  const x=await page.evaluate(()=>({raw:Array.from(forma.model.raw),positions:Array.from(forma.model.positions.filter((v,i)=>i%1063===0)),pins:forma.s.targets,
    id:forma.saveId,crop:forma.crop,ortho:!!forma.stage.camera.isOrthographicCamera,
    cam:[...forma.stage.camera.position.toArray(),...forma.stage.orbit.target.toArray()],layers:forma.s.layers.map(x=>[x.sealed||false,x.sources.map(x=>x.weight)])}))
  let max=0
  if(initial){
    for(const key of ['raw','positions'])max=Math.max(max,...x[key].map((v,i)=>Math.abs(v-initial[key][i])))
    assert.deepEqual(x.pins,initial.pins,label+' pins');assert.ok(max<1e-6,label+' geometry '+max)
    assert.equal(x.id,initial.id)
  }
  const {raw,positions,...light}=x
  result.states.push({label,max,...light});console.log(label,Object.keys(x.pins).length+' pins',max)
  return x
}
try{
  for(const id of ['asian']){
    await page.goto('http://127.0.0.1:'+port+'/?qa=1&preset='+id+'&motion=off')
    await ready()
    await edit(0,157.4)
    await edit(27,-1.2)
    await click('Save project (⌘S)')
    const start=await show(id+' start')
    assert.equal(start.pins[0],157.4);assert.equal(start.pins[27],-1.2)
    await click('Blend');await click('Start blend')
    await show('zero preview',start)
    await edit('Weight 1',35)
    const blended=await show('nonzero preview')
    assert.equal(Object.keys(blended.pins).length,0)
    assert.ok(blended.raw.some((v,i)=>Math.abs(v-start.raw[i])>.002))
    await edit('Weight 1',0)
    await show('back to zero',start)
    await edit('Weight 2',56)
    await click('Cancel blend');await show('after cancel',start)
    await click('Start blend');await edit('Weight 3',47);await click('Apply blend')
    const changed=await show('applied')
    assert.equal(changed.layers[0][0],true)
    await click('Remove blend 1')
    await show('after remove',start)
    await click('Undo (⌘Z)');await show('undo remove',changed)
    await click('Redo (⇧⌘Z)');await show('redo remove',start)
    const focus=page.getByLabel('Focus area',{exact:true})
    await focus.selectOption('feet')
    await page.keyboard.press('5')
    await page.getByLabel('Camera angle',{exact:true}).selectOption('right')
    await page.mouse.move(720,510)
    await page.mouse.wheel(0,-215);await page.waitForTimeout(100)
    await click('Save project (⌘S)')
    const camera=await show('saved angle',start)
    assert.ok(camera.ortho)
    await click('Fit view (F)')
    await page.keyboard.press('5')
    await click('Saved')
    await page.locator('.preset[data-key="'+start.id+'"]').click();await ready()
    const restored=await show('reopened angle',start)
    assert.ok(restored.ortho);assert.equal(restored.crop,'feet')
    assert.ok(restored.cam.every((v,i)=>Math.abs(v-camera.cam[i])<1e-7))
  }
  assert.deepEqual(result.errors,[])
}catch(e){
  console.error(e.stack);console.log(await page.locator('.toast').allTextContents());result.error=e.message;process.exitCode=1
  await page.screenshot({path:out+'failure.png'})
}finally{
  await writeFile(out+'checks.json',JSON.stringify(result,null,2));await browser.close()
}
