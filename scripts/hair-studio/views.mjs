import {legacyCut} from './legacy.mjs'
import {chromium} from 'playwright-core'
const browser=await chromium.launch({channel:'chrome'})
const page=await browser.newPage({viewport:{width:1300,height:840},reducedMotion:'reduce'})
page.on("pageerror",console.error);page.on("console",e=>{if(e.type()==="error")console.log(e.text())})
try{
 await page.goto((process.env.URL||'http://127.0.0.1:5848/editor.html')+'?tab=Style&tool=Hair&hair=studio&focus=head&preset=asian&qa')
 for(const [cut,view] of [['Waves','front'],['Waves','threeQuarter'],['Waves','back'],['Bob','front'],['Curls','left'],['Ponytail','threeQuarter'],['Braid','back']]){
  await legacyCut(page,cut)
  await page.evaluate(v=>{const f=window.forma;f.view.focus('head',v,false)},view)
  await page.screenshot({path:'output/hair-studio/'+cut+'-'+view+'.png',clip:{x:235,y:140,width:695,height:620}})
 }
}finally{await browser.close()}
