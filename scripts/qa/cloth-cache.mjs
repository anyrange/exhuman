// Exercise the real browser locks and IndexedDB in an isolated profile.
// The native endpoints are mocked. No project or private assets are loaded.
import {chromium} from 'playwright-core'
import assert from 'node:assert/strict'

const url='http://127.0.0.1:'+(process.env.PORT||5848)+'/cloth-cache-qa'
const browser=await chromium.launch({channel:'chrome'})
try{
  const context=await browser.newContext()
  const calls=[]
  await context.route(url,r=>r.fulfill({contentType:'text/html',body:'<!doctype html>'}))
  await context.route('**/api/clothing/**',async r=>{
    const request=r.request()
    const {positions}=request.postDataJSON()
    calls.push({positions,force:request.headers()['cache-control']==='no-cache'})
    const invalid=positions[0]===7
    await r.fulfill({json:{positions:invalid?[]:positions,stats:{seconds:2}}})
  })
  const open=async()=>{
    const page=await context.newPage()
    await page.goto(url)
    return page
  }
  const solve=(page,x=1,force=false)=>page.evaluate(async([x,force])=>{
    const {solveDrape}=await import('/src/clothing/drape.js')
    const result=await solveDrape({positions:[x,2,3]},undefined,undefined,force)
    return {cached:!!result.stats.cached,x:result.positions[0]}
  },[x,force])
  const [a,b]=await Promise.all([open(),open()])
  const both=await Promise.all([solve(a),solve(b)])
  assert.equal(calls.length,1)
  assert.equal(both.filter(r=>r.cached).length,1)
  await a.reload()
  assert.deepEqual(await solve(a),{cached:true,x:1})
  assert.deepEqual(await solve(a,1,true),{cached:false,x:1})
  assert.equal(calls.length,2)
  assert.ok(calls[1].force)
  // Corrupt a complete, valid-looking row. It must be replaced on read.
  await a.evaluate(async()=>{
    const db=await new Promise(resolve=>{
      const request=indexedDB.open('humanoit.cloth')
      request.onsuccess=()=>resolve(request.result)
    })
    const tx=db.transaction('results','readwrite')
    const request=tx.objectStore('results').openCursor()
    request.onsuccess=()=>{
      const row=request.result
      row.update({...row.value,data:JSON.stringify({positions:[9,2,3],stats:{seconds:2}})})
    }
    await new Promise((resolve,reject)=>{tx.oncomplete=resolve;tx.onabort=reject})
    db.close()
  })
  assert.deepEqual(await solve(b),{cached:false,x:1})
  assert.deepEqual(await solve(a),{cached:true,x:1})
  assert.deepEqual(await solve(a,5),{cached:false,x:5})
  for(let n=0;n<2;n++)await assert.rejects(solve(a,7),/Invalid garment fit/)
  assert.deepEqual(calls.map(c=>c.positions[0]),[1,1,1,5,7,7])
  console.log('Cloth cache passed across tabs, reload, forced bake, corruption and invalid native results.')
}finally{await browser.close()}
