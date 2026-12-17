import {chromium} from 'playwright-core'
import assert from 'node:assert/strict'
const browser=await chromium.launch({channel:'chrome'})
try{
  const page=await browser.newPage()
  const errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  const ready=()=>page.waitForFunction(()=>window.forma&&!forma.loading&&document.documentElement.dataset.ready==='true')
  const reload=async()=>{await page.reload();await ready()}
  const state=()=>page.evaluate(()=>[forma.saveId,forma.s.pose,forma.s.translations,forma.s.name])
  await page.goto((process.env.HUMANOIT_URL||'http://127.0.0.1:5848/')+'?qa=1&preset=asian')
  await ready()
  await page.evaluate(()=>forma.setPose('asianFitted'))
  await page.locator('.top-save').click();await ready()
  const saved=await state()
  assert(saved[0])
  const key='forma.current.v4'
  assert.equal(await page.evaluate(key=>localStorage.getItem(key),key),null)
  // Simulate an old draft tied to a manual save.
  const old=await page.evaluate(key=>{
    localStorage.removeItem('forma.savedProjectId')
    const draft=JSON.stringify({...forma.s,translations:{calf_r:[.03,0,0]},resetPoint:{id:forma.saveId}})
    localStorage.setItem(key,draft)
    return draft
  },key)
  await reload();assert.deepEqual(await state(),saved)
  await page.getByRole('button',{name:'Project menu'}).click()
  await page.getByText('Open old draft as copy').click();await ready()
  assert.deepEqual((await state())[2],{calf_r:[.03,0,0]})
  assert(!(await state())[0])
  await reload()
  await page.evaluate(()=>forma.setPose('squat'))
  assert.equal((await state())[1],'squat')
  await reload();assert.deepEqual(await state(),saved)
  await page.evaluate(()=>forma.setPose('stride'))
  await page.locator('.top-save').click();await ready()
  await page.evaluate(()=>forma.edit(s=>s.translations.calf_r=[0,.03,0],'drag'))
  await reload()
  assert.deepEqual(await state(),[saved[0],'stride',{},saved[3]])
  assert.equal(await page.evaluate(key=>localStorage.getItem(key),key),old)
  assert.deepEqual(errors,[])
  console.log('Manual saves, legacy recovery and refresh during unsaved edits passed')
}finally{await browser.close()}
