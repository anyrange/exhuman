// Freeze startup before any module can repair an unstyled first paint.
import assert from 'node:assert/strict'
import {chromium} from 'playwright-core'

const root=process.env.HUMANOIT_URL||'http://127.0.0.1:5848/'
const browser=await chromium.launch({channel:'chrome'})
try{
  const page=await browser.newPage({javaScriptEnabled:false})
  const {width,height}=page.viewportSize()
  for(const file of ['index.html','editor.html']){
    await page.goto(new URL(file,root).href)
    for(const action of ['open','reload']){
      if(action==='reload')await page.reload()
      const loader=page.locator('#loading')
      const label=file+' '+action
      assert.deepEqual(await loader.boundingBox(),{x:0,y:0,width,height},label)
      assert.equal(await loader.evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(28, 26, 24)',label)
      const bar=await loader.locator('progress').boundingBox()
      assert(bar&&Math.abs(bar.x+bar.width/2-width/2)<1&&Math.abs(bar.y+bar.height/2-height/2)<10,label)
    }
  }
  console.log('Editor loader is dark and centered before JavaScript on open and reload')
}finally{await browser.close()}
