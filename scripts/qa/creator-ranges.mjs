import {saveSettings} from './settings-controls.mjs'
// Exercises the real Ctrl/stepper bindings through browser input. Queries of
// internal state here are observations only. Run with dev or a built preview.
import {chromium} from 'playwright-core'
import assert from 'node:assert/strict'
import {mkdir,writeFile,readFile} from 'node:fs/promises'
import {bodyGroups} from '../../src/epic/ranges.js'

const root=process.env.HUMANOIT_URL||'http://127.0.0.1:5848/'
const out='output/qa/ranges/'
await mkdir(out,{recursive:true})
const browser=await chromium.launch({channel:'chrome',headless:true})
const page=await browser.newPage({viewport:{width:1520,height:1050},reducedMotion:'reduce'})
page.setDefaultTimeout(10000)
const result={before:[],transactions:[],ranges:[],errors:[]}
page.on('pageerror',e=>{console.error(e);result.errors.push(e.message)})
page.on('console',m=>{if(m.type()==='error'){console.error(m.text());result.errors.push(m.text())}})
const ready=()=>page.waitForFunction(()=>window.forma&&!forma.loading&&document.documentElement.dataset.ready==='true',null,{timeout:50000})
const button=name=>page.getByRole('button',{name,exact:true})
const click=name=>button(name).click()
const toggle=label=>page.locator('label.toggle').filter({hasText:label}).locator('.tlabel').click()
const field=id=>page.locator('.fields .param[data-control="'+id+'"]')
const track=id=>field(id).locator('.track')
const desc=id=>field(id).locator('xpath=ancestor::details[1]')
const show=async id=>{
  const g=desc(id)
  if(await g.count()&&!await g.evaluate(el=>el.open))await g.locator('summary').first().click()
  await field(id).scrollIntoViewIfNeeded()
}
async function rangeSetting(label){
  await click('Settings')
  await click('Body ranges')
  if(typeof label==='number')await page.getByRole('slider',{name:'Range multiplier'}).fill(String(label))
  else await toggle(label)
  await saveSettings(page)
}
async function state(){
  return page.evaluate(()=>({
    targets:{...forma.s.targets},fit:Array.from(forma.model.creatorValues||forma.model.values),
    visible:Array.from(forma.model.values),bounds:forma.bounds.map(b=>[b.min,b.max]),
    settings:forma.s.ranges,units:forma.units,undo:forma.undo.length,pending:!!forma.pending
  }))
}
async function snapshot(){
  return page.evaluate(()=>({
    raw:Array.from(forma.model.raw),fit:Array.from(forma.model.creatorValues||forma.model.values),
    visible:Array.from(forma.model.values),targets:{...forma.s.targets}
  }))
}
async function edit(id,value){
  await show(id)
  await track(id).click()
  await page.keyboard.insertText(String(value))
  await page.keyboard.press('Enter')
}
async function verify(name){
  const x=await page.evaluate(()=>{
    const ctx=forma
    const factor={cm:1,in:1/2.54,mm:10}[ctx.units]
    const [height]=(ctx.model.creatorValues||ctx.model.values)
    const opts={...ctx.s.ranges,scale:ctx.activeFile?.scale||1,height,target:ctx.s.targets[0]}
    const expected=ctx.body.native.ranges(opts)
    const read=c=>{
      const el=document.querySelector('.fields .param[data-control="'+c.id+'"]')
      const input=el.querySelector('input[type=number]'),range=el.querySelector('input[type=range]')
      const scale=c.metric?factor:1
      return [c.id,c.diagnostic,!!input.readOnly,range?[+range.min,+range.max]:null,
        [+input.min/scale,+input.max/scale],[expected[c.id].min,expected[c.id].max],input.value]
    }
    return {height,settings:opts,units:ctx.units,rows:ctx.body.controls.map(read)}
  })
  assert.equal(x.rows.length,30)
  for(const [id,diagnostic,ro,slider,value,expected] of x.rows){
    assert.equal(diagnostic,ro)
    if(ro){assert.equal(slider,null);continue}
    assert.deepEqual(slider,expected,name+' slider '+id)
    expected.forEach((n,i)=>assert(Math.abs(value[i]-n)<1e-10,name+' numeric '+id))
  }
  result.ranges.push({name,...x})
}
async function clear(){
  if(!await button('Clear pins').isDisabled())await click('Clear pins')
  assert.equal(Object.keys((await state()).targets).length,0)
}
async function load(preset){
  await page.goto(root+'?qa=1&preset='+preset+'&ranges=1')
  await ready()
  await page.evaluate(()=>document.fonts.ready)
}
try{
  await load('asian')
  await clear()
  result.before=await state()
  assert.deepEqual(result.before.targets,{})
  assert.equal(result.before.settings.unlock,false)
  assert(Math.abs(result.before.bounds[4][0]-60.81479)<.002)
  await verify('standard')
  await rangeSetting('Scale ranges by height')
  await verify('fixed')
  assert.equal((await state()).bounds[4][0],55)
  await rangeSetting('Unlock body ranges')
  await verify('unlocked')
  await rangeSetting(4)
  assert.equal((await state()).settings.multiplier,4)
  await verify('fixed ×4')
  await rangeSetting('Scale ranges by height')
  await verify('scaled ×4')
  await rangeSetting('Unlock body ranges')
  await verify('restored')
  for(const unit of ['in','mm','cm']){
    await click('Settings')
    await page.locator('.settings-editor [data-id="'+unit+'"]').click()
    await saveSettings(page)
    await verify(unit)
  }
  await click('Pin Height')
  await page.mouse.move(2,2)
  const taped=page.locator('.overlay .tape')
  assert.equal(await taped.count(),1,'Height guide should remain visible after the pointer leaves')
  await rangeSetting('Show measurements')
  assert.equal(await taped.count(),0)
  await rangeSetting('Show measurements')
  await show(4);await field(4).hover()
  assert.equal(await taped.count(),2,'The waist contour should appear alongside pinned height')
  assert.ok((await page.locator('.overlay .tape.hover').getAttribute('d')).length>120)
  await page.screenshot({path:out+'guides.png'})
  await page.mouse.move(2,2)
  assert.equal(await taped.count(),1)
  await click('Pin Global group')
  assert.deepEqual(Object.keys((await state()).targets).map(Number),[0,27,28,29])
  await click('Pin Global group')
  assert.deepEqual((await state()).targets,{})
  await edit(0,'154')
  const withSculpt=await snapshot()
  await toggle('Apply Humanoit sculpt')
  const plain=await snapshot()
  assert.deepEqual(plain.raw,withSculpt.raw);assert.deepEqual(plain.targets,withSculpt.targets)
  assert.notDeepEqual(plain.visible,withSculpt.visible)
  await toggle('Apply Humanoit sculpt')
  assert.deepEqual(await snapshot(),withSculpt)
  if(!await page.getByLabel('Show clothing',{exact:true}).isChecked())await toggle('Show clothing')
  const before=await state()
  await show(27)
  const rect=await track(27).boundingBox()
  await page.mouse.move(rect.x+rect.width/2,rect.y+rect.height/2)
  await page.mouse.down()
  await page.mouse.move(rect.x-rect.width,rect.y+rect.height/2,{steps:8})
  const fitting=await page.evaluate(()=>({shade:forma.stage.look.shade,visible:forma.stage.look.clothing,authored:forma.s.look.clothing!==false,skirt:forma.stage.figure.skirt.group.visible}))
  assert.deepEqual(fitting,{shade:'clay',visible:false,authored:true,skirt:false})
  await page.mouse.up()
  assert(await page.evaluate(()=>forma.stage.look.clothing!==false&&forma.stage.look.shade===forma.s.look.shade&&forma.stage.figure.skirt.group.visible))
  const after=await state()
  assert.equal(after.pending,false)
  assert.equal(after.undo,before.undo+1)
  assert.equal(after.targets[27],before.bounds[27][0])
  assert.deepEqual(Object.keys(after.targets),['0','27'])
  assert(after.fit[4]<after.bounds[4][0])
  for(const id of [0,9,10,22,24,28,29])assert(Math.abs(after.fit[id]-before.fit[id])<.001,'Fat drag moved control '+id)
  result.drag={before,after}
  await page.screenshot({path:out+'drag.png'})
  const original=await snapshot()
  await click('Inspect target ranges')
  assert.equal(await page.locator('dialog .limits-table tbody tr').count(),30)
  await page.screenshot({path:out+'report.png'})
  const pending=page.waitForEvent('download')
  await click('Download exact values')
  const file=await pending
  await file.saveAs(out+'report.json')
  const report=JSON.parse(await readFile(out+'report.json','utf8'))
  for(const {id,fit,sculpt,target,active} of report.rows){
    assert.equal(fit,original.fit[id]);assert.equal(sculpt,original.visible[id])
    assert.equal(target,original.targets[id]??null)
    assert.deepEqual([active.min,active.max],after.bounds[id])
  }
  await click('Done')
  assert.deepEqual(await snapshot(),original)
  await page.locator('.top-save').click();await page.waitForFunction(()=>!ultrahuman.loading)
  await page.reload()
  await ready()
  assert.deepEqual(await snapshot(),original)
  await clear()
  await load('asian')
  await clear()
  for(const [group,ids] of Object.entries(bodyGroups)){
    if(group==='Diagnostics')continue
    for(const id of ids){
      for(const [key,index] of [['Home',0],['End',1]]){
        await show(id)
        const before=await state()
        await track(id).press(key)
        const a=await state()
        const endpoint=before.bounds[id][index]
        assert.equal(a.pending,false)
        assert.equal(a.targets[id],endpoint,group+' target '+id+' '+key)
        assert.equal(a.undo,Math.min(90,before.undo+1))
        assert.deepEqual(Object.keys(a.targets),[String(id)])
        assert(a.fit.every(Number.isFinite))
        if(id===27){
          assert(Math.abs(a.fit[id]-endpoint)<.001)
          for(const k of [0,9,10,22,24,28,29])assert(Math.abs(a.fit[k]-before.fit[k])<.001,'Fat endpoint moved control '+k)
        }
        result.transactions.push({group,id,key,endpoint,fit:a.fit[id],height:a.fit[0],visible:a.visible[id],bounds:a.bounds[id]})
        await clear()
      }
    }
    console.log(group,result.transactions.length)
  }
  assert.equal(result.transactions.length,56)
  await verify('all cleared')
  assert.deepEqual(result.errors,[])
  console.log('Verified both endpoints for all 28 controls, two diagnostics, mixed pins, settings, numeric units, drag, report and precise reload.')
}catch(e){
  await page.screenshot({path:out+'failure.png'})
  throw e
}finally{
  await writeFile(out+'checks.json',JSON.stringify(result,null,2))
  await browser.close()
}
