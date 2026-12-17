// Run from Humanoit. JSON is written to stdout only. With --serve, only
// immutable, locally bundled lab resources are served, never the project.
import {createServer} from 'node:http'
import {resolve} from 'node:path'
import {isIP} from 'node:net'
import {stat} from 'node:fs/promises'
import {build} from 'vite'
import {chromium} from 'playwright-core'

const args=process.argv.slice(2)
const option=(name,def)=>args.find(a=>a.startsWith('--'+name+'='))?.split('=')[1]??def
const serve=args.includes('--serve'),file=args.find(a=>!a.startsWith('--'))
if(args.includes('--help')||!serve&&!file){
  console.log(`node scripts/hair-studio/game-bench.mjs game.zip [--pairs=24] [--counts=1,4,12] [--levels=near,mid,crowd,auto]
node scripts/hair-studio/game-bench.mjs --serve [--host=192.168.1.20] [--port=5917]

Benchmark uses an isolated headless Chrome window and a 1280 × 720 framebuffer.
It reports frame, CPU submission and GPU timings separately. GPU timers require
EXT_disjoint_timer_query_webgl2. A headless result says nothing about phone speed.
For a phone, serve on the computer's LAN IPv4 address on a trusted network, visit
the printed URL on the handset, and select a local game ZIP on that device.
The page has measurement instructions and a JSON download. Ctrl+C stops serving.`)
  process.exit(args.includes('--help')?0:1)
}
const host=serve?option('host','127.0.0.1'):'127.0.0.1',port=Number(option('port',5917))
const pairs=Number(option('pairs',24)),counts=option('counts','1,4,12').split(',').map(Number)
const levels=option('levels','near,mid,crowd,auto').split(',')
if(isIP(host)!==4||!Number.isInteger(port)||port<1024||port>65535)throw Error('Choose an IPv4 address and valid port')
if(!serve){
  if(!Number.isInteger(pairs)||pairs<2||pairs>300||counts.some(n=>![1,4,12].includes(n))||
    levels.some(l=>!['portrait','near','mid','crowd','auto'].includes(l)))throw Error('Check --help for valid test settings')
  const s=await stat(file)
  if(!s.isFile()||s.size>64*1024*1024||!/\.zip$/i.test(file))throw Error('Choose a game ZIP up to 64 MiB')
}
const root=resolve('scripts/hair-studio')
const {output}=await build({configFile:false,root,base:'./',logLevel:'error',publicDir:false,envDir:false,
  build:{write:false,target:'es2022',rollupOptions:{input:resolve(root,'game-lab.html')}}})
const assets=new Map(output.map(x=>['/'+x.fileName,x.code??x.source]))
const server=createServer((req,res)=>{
  const path=req.url==='/'?'/game-lab.html':req.url
  if(req.method!=='GET'||!assets.has(path)){res.writeHead(404);res.end();return}
  res.writeHead(200,{'Content-Type':path.endsWith('.html')?'text/html; charset=utf-8':'text/javascript; charset=utf-8',
    'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'})
  res.end(assets.get(path))
})
await new Promise((resolve,reject)=>server.once('error',reject).listen(port,host,resolve))
const origin='http://'+host+':'+port
if(serve)console.log('Game hair lab · '+origin+'/')
else{
  let browser
  try{
    browser=await chromium.launch({channel:'chrome',headless:true,args:['--disable-background-networking']})
    const page=await browser.newPage({viewport:{width:1600,height:1050},serviceWorkers:'block'})
    page.on('console',m=>{if(m.type()==='error')console.error(m.text())})
    page.on('pageerror',e=>console.error(e.message))
    await page.route('**/*',r=>r.request().url().startsWith(origin+'/')?r.continue():r.abort())
    await page.goto(origin)
    await page.waitForFunction(()=>window.gameLab,{},{timeout:10000})
    await page.locator('#file').setInputFiles(resolve(file))
    await page.waitForFunction(()=>{const state=window.gameLab.status();return state.ready||state.error})
    const state=await page.evaluate(()=>window.gameLab.status())
    if(state.error)throw Error(state.error)
    const results=[]
    for(const count of counts)for(const level of levels){
      const row=await page.evaluate(opts=>window.gameLab.measure(opts),{count,level,pairs})
      results.push(row)
      console.error(count+' × '+level+' · frame p95 '+row.frameMs.on.p95+' ms · '+row.timerStatus)
    }
    console.log(JSON.stringify(results,null,2))
  }finally{await browser?.close();server.close()}
}
