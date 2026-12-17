import {chromium} from 'playwright-core'
import assert from 'node:assert/strict'
import {mkdirSync} from 'node:fs'
const url=process.env.URL||'http://127.0.0.1:5848/'
const out='output/skin/'
mkdirSync(out,{recursive:true})
const browser=await chromium.launch({channel:'chrome'})
try{
 const page=await browser.newPage({viewport:{width:1480,height:940},reducedMotion:'reduce'})
 const errors=[]
 page.on('pageerror',e=>{console.error(e.message);errors.push(e.message)})
 page.on('console',e=>{if(e.type()==='error'||e.text().includes('GL_INVALID')){console.error(e.text());errors.push(e.text())}})
 await page.goto(url+"editor.html"+'?tab=Style&tool=Skin&focus=head&qa=1')
 await page.waitForFunction(()=>window.forma)
 const panel=page.locator('.skin-panel')
 await panel.waitFor()
 await page.screenshot({path:out+'project-editor.png'})
 await panel.getByText('Macro',{exact:true}).click()
 await panel.getByLabel('Skin finish').selectOption('Dewy')
 await panel.getByLabel('Skin tone #714335').click()
 assert.equal(await page.evaluate(()=>forma.s.look.skin),'#714335')
 await page.evaluate(()=>forma.travel(-1))
 assert.notEqual(await page.evaluate(()=>forma.s.look.skin),'#714335')
 await page.evaluate(()=>forma.travel(1))
 assert.equal(await page.evaluate(()=>forma.s.look.skin),'#714335')
 await panel.getByLabel('Inspect skin').selectOption('Thickness')
 await page.evaluate(()=>forma.switchSub('Hair'))
 assert.equal(await page.evaluate(()=>forma.stage.figure.surface.uniforms.skinLight.value.z),0)
 await page.evaluate(()=>forma.switchSub('Skin'))
 await panel.getByText('Reset skin',{exact:true}).click()
 assert.equal(await page.evaluate(()=>forma.s.look.skinOil),28)
 assert.deepEqual(errors,[])
 console.log('Style / Skin, undo and redo, inspection exit and skin reset passed')
}finally{await browser.close()}
