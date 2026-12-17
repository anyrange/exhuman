// HAIR_BROWSER=1 node --test tests/hair-studio/mesh-solve.test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {once} from 'node:events'
import {createServer} from 'node:http'
import {extname} from 'node:path'
import {build} from 'esbuild'
import {chromium} from 'playwright-core'

if(process.env.HAIR_BROWSER==='1')test('threaded hair import runs outside the editor and can be cancelled and retried',async t=>{
  // Serve only the production worker, solver assets and an in-memory page.
  // No isolation headers on this host, no model pack or Companion required.
  const bundle=async options=>(await build({bundle:true,format:'esm',write:false,...options})).outputFiles[0].contents
  const routes=new Map([
    ['/',Buffer.from('<button disabled>Grow</button><script type="module" src="/run.js"></script>')],
    ['/pack-worker.js',await bundle({entryPoints:['src/platform/web/worker.js']})],
    ['/run.js',await bundle({define:{'import.meta.env.BASE_URL':'"/"'},stdin:{resolveDir:process.cwd(),contents:`
      import {example} from './src/hair-studio/example.js'
      import {solve,fitDefaults,fittedGeometry} from './src/hair-studio/import.js'
      await navigator.serviceWorker.register('/pack-worker.js',{type:'module'})
      await navigator.serviceWorker.ready
      const geo=fittedGeometry(example(),fitDefaults)
      const button=document.querySelector('button')
      button.onclick=()=>{
        window.job=new AbortController()
        window.result=solve(geo,fitDefaults,()=>{},job.signal)
          .then(g=>g.links.length,e=>e.message)
      }
      button.disabled=false
    `}})]
  ])
  for(const path of (await readFile('services/web-assets.txt','utf8')).split('\n')){
    if(path.startsWith('hair-solver/'))routes.set('/'+path,await readFile('public/'+path))
  }
  const server=createServer((req,res)=>{
    const path=req.url.split('?')[0],body=routes.get(path)
    const type={'.js':'text/javascript','.wasm':'application/wasm'}[extname(path)]||'text/html'
    if(!body)return res.writeHead(404).end()
    res.writeHead(200,{'Content-Type':type}).end(body)
  }).listen(0,'127.0.0.1')
  await once(server,'listening')
  t.after(()=>server.close())
  const browser=await chromium.launch({channel:'chrome',headless:true})
  t.after(()=>browser.close())
  const page=await browser.newPage()
  const errors=[]
  page.context().on('page',p=>p.on('pageerror',e=>errors.push(e.message)))
  page.on('pageerror',e=>errors.push(e.message))
  await page.goto('http://127.0.0.1:'+server.address().port)
  await page.waitForFunction(()=>navigator.serviceWorker.controller!==null)
  assert.equal(await page.evaluate(()=>crossOriginIsolated),false)
  async function start(){
    const opened=page.context().waitForEvent('page')
    await page.getByRole('button',{name:'Grow'}).click()
    const popup=await opened
    await popup.getByText(/Growing/).waitFor()
    assert(await popup.evaluate(()=>crossOriginIsolated&&!window.opener))
    return popup
  }
  const first=await start()
  await first.getByRole('button',{name:'Cancel solve'}).click()
  assert.equal(await page.evaluate(()=>window.result),'Solve cancelled')
  const second=await start()
  await page.evaluate(()=>window.job.abort())
  assert.equal(await page.evaluate(()=>window.result),'Solve cancelled')
  if(!second.isClosed())await second.waitForEvent('close')
  const last=await start()
  assert.equal(await page.evaluate(()=>window.result),20000)
  if(!last.isClosed())await last.waitForEvent('close')
  assert.equal(page.context().pages().length,1)
  assert.deepEqual(errors,[])
})
