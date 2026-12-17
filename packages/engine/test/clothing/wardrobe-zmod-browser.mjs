// Set ZMOD to the initial block and optionally ZMOD_APPEND to a second block.
import {chromium} from 'playwright-core'
import assert from 'node:assert/strict'
import {mkdir,readFile} from 'node:fs/promises'
import {appendBlock,readZmod} from '../../src/clothing/wardrobe-zmod.js'
const file=process.env.ZMOD
if(!file)throw Error('Set ZMOD to a local .zmod file.')
const second=process.env.ZMOD_APPEND
const expected=readZmod(await readFile(file))
const browser=await chromium.launch({channel:'chrome',headless:true})
const page=await browser.newPage({viewport:{width:1580,height:990},reducedMotion:'reduce'})
const output='output/playwright/clothing-zmod'
const url=new URL(process.env.HUMANOIT_URL||'http://127.0.0.1:5848/')
const errors=[]
page.on('pageerror',error=>errors.push(error.message))
page.on('console',m=>{if(m.type()==='error')errors.push(m.text())})
page.setDefaultTimeout(45000)
const ready=()=>page.waitForFunction(()=>document.documentElement.dataset.ready==='true'&&!window.forma?.loading)
const panel=page.locator('.garment-inspector')
const shot=name=>page.screenshot({path:output+'/'+name+'.png'})
const selected=()=>page.evaluate(()=>forma.s.wardrobe?.items.find(item=>item.id===forma.s.wardrobe.selected))
try{
  await mkdir(output,{recursive:true})
  url.search='?qa=1&preset=asian&pose=asianFitted&tab=Style&tool=Clothing'
  await page.goto(url.href,{waitUntil:'domcontentloaded'})
  await ready()
  await panel.getByRole('button',{name:'Import',exact:true}).click()
  const choose=page.waitForEvent('filechooser')
  await panel.getByRole('button',{name:/2D block/}).click()
  await (await choose).setFiles(file)
  await page.locator('.draft-svg').waitFor()
  const item=await selected()
  assert.equal(item.name,expected.name)
  assert.deepEqual(item.pattern,expected.pattern)
  assert.deepEqual(item.regions,expected.regions)
  await page.waitForFunction(()=>forma.clothing.instances().every(r=>!r.instance.active))
  const stats=await page.evaluate(()=>{
    const instance=forma.clothing.instances()[0].instance
    return {finite:instance.cloth.positions.every(Number.isFinite),vertices:instance.cloth.positions.length/3,diagnostics:instance.diagnostics()}
  })
  assert.ok(stats.finite&&stats.vertices>0)
  await shot('imported')
  await page.keyboard.press('Meta+z')
  await ready()
  await page.waitForFunction(()=>!forma.s.wardrobe?.items.length)
  await page.keyboard.press('Meta+Shift+z')
  await ready()
  await page.waitForFunction(()=>forma.s.wardrobe?.items.length===1)
  assert.deepEqual(await selected(),item)
  if(second){
    appendBlock(expected,readZmod(await readFile(second)))
    await panel.getByRole('button',{name:'Import',exact:true}).click()
    const choose=page.waitForEvent('filechooser')
    await panel.getByRole('button',{name:'Add block to pattern'}).click()
    await (await choose).setFiles(second)
    const hasPanels=n=>page.waitForFunction(count=>forma.s.wardrobe?.items[0]?.pattern.panels.length===count,n)
    await hasPanels(expected.pattern.panels.length)
    const both=await selected()
    assert.equal(both.id,item.id)
    assert.deepEqual(both.pattern,expected.pattern)
    assert.deepEqual(both.regions,expected.regions)
    await page.waitForFunction(()=>forma.clothing.instances().every(r=>!r.instance.active))
    assert.ok(await page.evaluate(()=>forma.clothing.instances()[0].instance.cloth.positions.every(Number.isFinite)))
    await shot('appended')
    await page.keyboard.press('Meta+z')
    await ready()
    await hasPanels(item.pattern.panels.length)
    assert.deepEqual(await selected(),item)
    await page.keyboard.press('Meta+Shift+z')
    await ready()
    await hasPanels(expected.pattern.panels.length)
    assert.deepEqual(await selected(),both)
    console.log('PASS append',both.pattern.panels.map(p=>p.name))
  }
  assert.deepEqual(errors,[])
  console.log('PASS',item.name,item.pattern.panels.length,'panels',stats)
}catch(error){
  await shot('failed').catch(()=>{})
  console.log(errors,await page.locator('.toast').innerText().catch(()=>''))
  throw error
}finally{await browser.close()}
