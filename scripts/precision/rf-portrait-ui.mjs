import {chromium} from 'playwright-core'
import assert from 'node:assert/strict'
import {mkdirSync} from 'node:fs'
const dir='output/playwright/rig-fit/review/'
mkdirSync(dir,{recursive:true})
const browser=await chromium.launch({channel:'chrome'})
try{
 const page=await browser.newPage({viewport:{width:1460,height:1020},deviceScaleFactor:1.5})
 const panel=page.locator('.face-balance')
 const click=name=>panel.getByRole('button',{name,exact:true}).click()
 const capture=async name=>{
   await page.waitForTimeout(300)
   await page.screenshot({path:dir+name+'.png',clip:{x:410,y:265,width:450,height:565}})
 }
 const url=process.env.HUMANOIT_URL||'http://127.0.0.1:5848/'
 await page.goto(url+'editor.html?preset=asian&tab=Face&tool=Shape&focus=head&balance=guides&motion=off')
 await page.waitForSelector('.rf-mask')
 if(await page.locator('.pg-nav-mode').innerText()==='Persp')await page.locator('.pg-nav-mode').click()
 await page.waitForTimeout(800)
 await click('Show or hide guides')
 await capture('original')
 const run=async(name)=>{
   await click('Fit RF')
   await panel.getByLabel('Balance Blend').waitFor({timeout:50000})
   console.log(name,await panel.locator('.bal-info').first().innerText())
   await capture(name)
   await click('Show or hide guides')
   await capture(name+'-mask')
   await click('Show or hide guides')
   await click('Apply balance')
   const result=await page.evaluate(()=>structuredClone(forma.s.head))
   await page.evaluate(()=>forma.travel(-1))
   return result
 }
 const main=await run('face')
 await click('All features')
 const brows=await run('face-brows')
 assert.deepEqual(main.values,brows.values)
 for(const side of ['left','right']){
   for(const [key,value] of Object.entries(main.anatomy[side]))assert.equal(brows.anatomy[side][key],value)
 }
}finally{await browser.close()}
