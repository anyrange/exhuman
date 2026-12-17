import {chromium} from 'playwright-core'
import {mkdirSync} from 'node:fs'
import {resolve} from 'node:path'
const dir=process.env.SHOTS||'output/wardrobe'
const port=process.env.PORT||5848
mkdirSync(dir,{recursive:true})
const browser=await chromium.launch({headless:true,channel:'chrome'})
try{
 const page=await browser.newPage({viewport:{width:+process.env.W||830,height:+process.env.H||840}})
 await page.routeWebSocket(/ws:/,()=>{})
 const file=(process.env.NATIVE==='1'?'native-':'')+(process.env.STUDIO==='1'?'studio.html':'stage.html')
 await page.route('**/scripts/wardrobe/'+file,r=>r.fulfill({contentType:'text/html',body:'<!doctype html><style>body{margin:0}</style><script type="module" src="/scripts/wardrobe/fitting.js"></script>'}))
 page.on('pageerror',e=>console.log(e.message))
 page.on('console',e=>{if(e.type()==='error')console.log(e.text().slice(0,720))})
 await page.goto('http://127.0.0.1:'+port+'/scripts/wardrobe/'+file)
 await page.waitForFunction(()=>window.fitWardrobe)
 for(const arg of process.argv.slice(2)){
   const [label,data='']=arg.split('=')
   const params=data?data.split(',').map((q,i)=>(i>=2&&i<=5)||(i>=9&&i<=10)?Number(q):q):[]
   const tris=await page.evaluate(args=>window.fitWardrobe(...args),params)
   await page.screenshot({path:resolve(dir,label+'.jpg'),quality:97})
   console.log(label,tris)
 }

 if(process.env.GLB==='1')console.log(JSON.stringify(await page.evaluate(()=>window.checkWardrobe())))
}finally{await browser.close()}
