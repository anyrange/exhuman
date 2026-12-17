// Run after build:web. Intercept every request in a fresh browser context.
// Neither the production hostname nor a real project or Companion is contacted.
import assert from 'node:assert/strict'
import {randomBytes} from 'node:crypto'
import {once} from 'node:events'
import {readFile} from 'node:fs/promises'
import {chromium} from 'playwright-core'
import {webServer} from '../../deploy/web.mjs'

const site='https://humanoit.dev'
const password=randomBytes(32).toString('hex')
const server=webServer(undefined,undefined,{file:':memory:',password})
server.listen(0,'127.0.0.1')
await once(server,'listening')
const local='http://127.0.0.1:'+server.address().port
const browser=await chromium.launch({channel:'chrome'})
const reports=[]
const requests=[]
const errors=[]
async function context(origin=site,privacy=false){
  const ctx=await browser.newContext({serviceWorkers:'block'})
  await ctx.addInitScript(privacy=>{
    // Model a non-automated visitor exclusively inside the synthetic fixture.
    Object.defineProperty(navigator,'webdriver',{value:false})
    if(privacy)Object.defineProperty(navigator,'globalPrivacyControl',{value:true})
  },privacy)
  await ctx.route('**/*',async route=>{
    const request=route.request()
    const {origin:target,pathname}=new URL(request.url())
    if(target!==origin)return route.abort()
    if(pathname==='/fixture'){
      const source=await readFile('src/platform/web/usage.js','utf8')
      return route.fulfill({contentType:'text/html',body:`<button>Use editor</button>
        <script type="module">${source}\nstartUsage()?.()</script>`})
    }
    const headers=await request.allHeaders()
    if(pathname==='/activity'){
      requests.push(request.method())
      if(request.method()==='POST'){
        assert.equal(headers.referer,undefined)
        assert.equal(headers.cookie,undefined)
        reports.push(request.postDataJSON())
      }
    }
    const response=await fetch(local+pathname,{method:request.method(),
      headers:headers.origin?{Origin:headers.origin,'Content-Type':headers['content-type']||''}:{},
      redirect:'error',body:request.postDataBuffer()})
    await route.fulfill({status:response.status,headers:Object.fromEntries(response.headers),
      body:response.body?Buffer.from(await response.arrayBuffer()):undefined})
  })
  const page=await ctx.newPage()
  page.on('pageerror',error=>errors.push(error.message))
  return page
}
const received=(page,event)=>page.waitForResponse(response=>response.url()===site+'/activity'&&
  response.request().method()==='POST'&&response.request().postDataJSON().event===event&&response.status()===204,
  {timeout:5000})
try{
  const page=await context()
  await Promise.all([received(page,'visit'),page.goto(site+'/')])
  const about=page.getByRole('button',{name:'About Humanoit'})
  await about.waitFor({timeout:5000})
  await Promise.all([received(page,'visit'),page.reload()])
  await Promise.all([received(page,'ready'),page.goto(site+'/fixture')])
  await page.getByRole('button').dispatchEvent('pointerdown')
  assert(!reports.some(e=>e.event==='active'))
  await Promise.all([received(page,'active'),page.getByRole('button').click()])
  await page.keyboard.press('ArrowDown')
  await Promise.all([received(page,'visit'),page.goto(site+'/')])
  await about.click()
  const preference=page.getByText('Include this browser in usage counts')
  await preference.click()
  assert.equal(await page.evaluate(()=>localStorage.getItem('humanoit.usage')),'off')
  const before=requests.length
  await page.reload()
  await about.waitFor({timeout:5000})
  for(const origin of [site,local]){
    const isolated=await context(origin,origin===site)
    await isolated.goto(origin+'/fixture')
    await isolated.getByRole('button').click()
    assert.equal(await isolated.evaluate(()=>localStorage.getItem('humanoit.usage')),null)
  }
  assert.equal(requests.length,before)
  assert.deepEqual(reports.map(e=>e.event),['visit','visit','ready','active','visit'])
  assert.equal(new Set(reports.map(e=>e.id)).size,1)
  // Let Chrome process redirects and Set-Cookie directly on loopback.
  // Translate only the test server's own form origin at the HTTP boundary.
  server.prependListener('request',req=>{
    if(req.headers.origin===local)req.headers.origin=site
  })
  const admin=await browser.newPage()
  admin.on('pageerror',error=>errors.push(error.message))
  admin.setDefaultTimeout(5000)
  await admin.goto(local+'/usage/')
  await admin.getByLabel('Dashboard password').fill(password)
  await admin.getByRole('button',{name:'Sign in'}).click()
  await admin.getByRole('button',{name:'Sign out'}).waitFor()
  const [session]=await admin.context().cookies(local+'/usage/')
  assert(session.secure&&session.httpOnly)
  assert.equal(session.path,'/usage/')
  assert(Math.abs(session.expires-Date.now()/1000-2592000)<60)
  assert.equal((await admin.context().cookies(local+'/editor')).length,0)
  await admin.reload()
  assert.equal(await admin.locator('strong').innerText(),'1')
  assert.deepEqual(await admin.locator('.daily tbody td').allTextContents(),['1','1','0','1','1','1','0'])
  await admin.getByRole('button',{name:'Sign out'}).click()
  await admin.getByLabel('Dashboard password').waitFor()
  assert.equal((await admin.context().cookies(local+'/usage/')).length,0)
  assert.deepEqual(errors,[])
  console.log('Usage checks passed for the built launcher, simulated ready state, trusted input, privacy controls and dashboard.')
}finally{
  await browser.close()
  server.close()
}
