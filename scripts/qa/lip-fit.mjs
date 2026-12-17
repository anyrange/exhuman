// Synthetic input and synthetic provider. No photo fixtures or paid requests.
import assert from 'node:assert/strict'
import {chromium} from 'playwright-core'
import {unzipSync} from 'fflate'
import {readFile} from 'node:fs/promises'

const base=new URL(process.env.HUMANOIT_URL||'http://127.0.0.1:5848/')
const browser=await chromium.launch({channel:'chrome',args:['--enable-unsafe-swiftshader']})
try{
  const page=await browser.newPage({viewport:{width:1310,height:850},serviceWorkers:'block'})
  const errors=[],requests=[]
  let height,available=false
  page.on('pageerror',e=>errors.push(e.message))
  page.on('console',m=>{if(/Shader Error|VALIDATE_STATUS|INVALID_|too many textures/i.test(m.text()))errors.push(m.text())})
  page.setDefaultTimeout(60000)
  await page.route('**/*',r=>{
    const req=r.request(),url=new URL(req.url())
    if(url.origin!==base.origin)return r.abort()
    if(url.pathname==='/api/forma-lips/status')return r.fulfill({json:{available,message:'No test key.'}})
    if(url.pathname==='/api/forma-lips/height'){
      requests.push(req.postDataJSON())
      return requests.length===1?r.fulfill({status:400,json:{error:'Test provider error'}}):r.fulfill({json:{image:height}})
    }
    return req.method()==='GET'?r.continue():r.abort()
  })
  await page.goto(new URL('editor.html?qa=1&motion=off&tab=Face&tool=Precision&precision=Lips&focus=mouth',base).href)
  await page.waitForFunction(()=>window.forma?.model&&!forma.loading&&document.documentElement.dataset.ready==='true')
  const images=await page.evaluate(()=>{
    function draw(w,h,fn){
      const canvas=Object.assign(document.createElement('canvas'),{width:w,height:h})
      const g=canvas.getContext('2d'),pixels=g.createImageData(w,h)
      for(let y=0;y<h;y++)for(let x=0;x<w;x++)pixels.data.set([...fn(x,y),255],4*(y*w+x))
      g.putImageData(pixels,0,0)
      return canvas.toDataURL()
    }
    const source=draw(256,168,(x,y)=>{
      const u=(x-128)/85,h=1-u*u,v=y-84-8*u
      if(h<=0||v<=-24*h||v>=30*h)return [228,174,142]
      if(Math.abs(v)<1.5)return [39,17,19]
      return v<0?[173,67,81]:[208,94,113]
    })
    return {source,height:draw(512,288,(x,y)=>Array(3).fill(128+25*Math.sin(.57*x+.08*y)))}
  })
  height=images.height
  const dialog=page.locator('dialog.lip-dialog')
  const button=name=>page.getByRole('button',{name,exact:true})
  const idle=()=>page.waitForFunction(()=>document.querySelector('dialog.lip-dialog')?.getAttribute('aria-busy')==='false')
  const upload=async()=>{
    await button('Fit lips from photo').click()
    await dialog.locator('input[type=file]').setInputFiles({name:'synthetic.png',mimeType:'image/png',buffer:Buffer.from(images.source.split(',')[1],'base64')})
    await idle()
    assert.ok(await button('Apply lips').isEnabled(),await dialog.innerText())
  }
  const state=()=>page.evaluate(()=>[forma.undo.length,forma.s.look.lipMap?.slice(0,15)??null,JSON.stringify(forma.s.head)])
  const initial=await state()
  await upload()
  assert.ok(await button('Generate with Nano Banana').isDisabled())
  await dialog.getByRole('button',{name:'Closed',exact:true}).click()
  assert.ok(await button('Apply lips').isDisabled())
  await button('Undo trace edit').click()
  await button('Fit lips').click()
  await idle()
  assert.ok(await button('Apply lips').isEnabled())
  await button('Cancel').click()
  assert.deepEqual(await state(),initial)
  available=true
  await upload()
  const frame=()=>dialog.locator('.lip-render canvas').evaluate(c=>c.toDataURL())
  const local=await frame()
  for(const label of ['Original','Turn','Relight','Smile','Fitted']){
    await dialog.getByRole('button',{name:label,exact:true}).click()
    await idle()
    assert.equal(await frame()===local,label==='Fitted',label)
  }
  assert.equal(requests.length,0)
  const generate=async()=>{await button('Generate with Nano Banana').click();await idle()}
  await generate()
  assert.match(await dialog.innerText(),/Test provider error/)
  assert.ok(await button('Apply lips').isEnabled())
  assert.ok(await frame()===local)
  await generate()
  assert.equal(requests.length,2)
  assert.deepEqual(Object.keys(requests[1]).sort(),['chart','requestId'])
  const png=Buffer.from(requests[1].chart.split(',')[1],'base64')
  assert.deepEqual([png.readUInt32BE(16),png.readUInt32BE(20)],[512,288])
  assert.ok(await frame()!==local)
  await button('Use local surface').click()
  assert.ok(await frame()===local)
  await button('Use generated surface').click()
  await button('Apply lips').click()
  const applied=await state()
  assert.equal(applied[0],initial[0]+1)
  assert.equal(applied[1],'lip1:generated:')
  assert.notEqual(applied[2],initial[2])
  assert.ok(await page.evaluate(async()=>{
    const {bundle,readProject}=await import('/src/app/storage.js')
    const project=await readProject(await bundle(forma.s))
    return project.look.lipMap===forma.s.look.lipMap&&!project.attachments.faceReferenceFront
  }))
  const download=page.waitForEvent('download')
  await button('Export maps').click()
  const files=unzipSync(await readFile(await (await download).path()))
  assert.ok(files['normal.png']&&files['material.json'])
  await page.keyboard.press('ControlOrMeta+z')
  await page.waitForFunction(()=>!forma.s.look.lipMap&&!forma.loading)
  assert.deepEqual(await state(),initial)
  await page.keyboard.press('ControlOrMeta+Shift+z')
  await page.waitForFunction(()=>forma.s.look.lipMap&&!forma.loading)
  assert.deepEqual(await state(),applied)
  // Reuse an existing synthetic portrait, independently of the upload input.
  await page.evaluate(async()=>{
    const {saveAsset}=await import('/src/app/storage.js')
    const bytes=await (await fetch('./thumbs/head-iris.jpg')).arrayBuffer()
    const front=await saveAsset(bytes,'portrait.jpg',{x:0,y:0,height:.3,flip:true})
    forma.s.attachments.faceReferenceFront=front
    await forma.dom.references.showFaces('Front')
    await forma.dom.references.runAppearance('lips')
  })
  await idle()
  assert.match(await dialog.innerText(),/Portrait scale/)
  await dialog.getByText('Shape',{exact:true}).click()
  await button('Fit lips').click()
  await idle()
  assert.match(await dialog.innerText(),/Surface only/)
  await button('Cancel').click()
  assert.deepEqual(await state(),applied)
  assert.equal(requests.length,2)
  assert.deepEqual(errors,[])
  console.log('Lips passed. Local fit, manual correction, cancel, preview modes, mock generation, recovery, apply, project reload, export, undo and redo.')
}finally{await browser.close()}
