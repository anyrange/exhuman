import {legacyCut} from './legacy.mjs'
import {chromium} from 'playwright-core'
import {mkdirSync} from 'node:fs'
import assert from 'node:assert/strict'
import {N,children,settings,style,stride,preset} from '../../src/hair-studio/curves.js'
const dir=process.env.HAIR_QA_DIR||'output/hair-studio/'
mkdirSync(dir,{recursive:true})
const browser=await chromium.launch({channel:'chrome'})
const page=await browser.newPage({viewport:{width:1400,height:960},reducedMotion:'reduce'})
page.setDefaultTimeout(12000)
const errors=[]
page.on('pageerror',e=>{console.error(e);errors.push(e.message)})
page.on('console',e=>{if(e.type()==='error'){console.error(e.text());errors.push(e.text())}})
const click=async name=>page.locator('.groom-studio').getByRole('button',{name,exact:true}).first().click()
const url=process.env.URL||'http://127.0.0.1:5848/editor.html'
const calls=[]
// Use a bundled procedural preset at the model boundary. No paid images,
// external API calls or local model installation required.
function sample(){
  const base=preset('waves'),groom=settings('waves')
  const roots=base.src.filter((_,i)=>i%stride<3)
  const {out,ids}=children(base,style(base,groom,roots),groom)
  const n=ids.length,buffer=new ArrayBuffer(16+4*(n+out.length))
  new Uint32Array(buffer,0,4).set([n,N,0x352729,0x31464853])
  const keys=new Uint32Array(buffer,16,n),xyz=new Float32Array(buffer,16+4*n)
  for(let i=0;i<n;i++)keys[i]=i
  for(let i=0;i<xyz.length;i++)xyz[i]=(out[i]*1000-[0,1575,30][i%3])/.85
  return Buffer.from(buffer)
}
let selected
try{
  await page.route('**/api/forma-hair/*',async r=>{
    const action=r.request().url().split('/').at(-1)
    calls.push(action)
    if(action==='status')return r.fulfill({json:{concept:true,safeHair:true}})
    if(action==='concept'){
      assert.equal(r.request().postDataJSON().portrait,true)
      const image=await page.evaluate(i=>{
        const c=document.createElement('canvas'),g=c.getContext('2d')
        g.fillStyle=['brown','black','tan','gold'][i];g.fillRect(0,0,100,100)
        return c.toDataURL()
      },r.request().postDataJSON().variant)
      return r.fulfill({json:{image}})
    }
    if(action==='safe-start'){selected=r.request().postDataJSON().image;return r.fulfill({json:{task:'fixture-task'}})}
    if(action==='safe-poll')return r.fulfill({body:sample(),contentType:'application/octet-stream'})
    throw Error(action)
  })
  await page.goto(url+'?qa&tab=Style&tool=Hair&focus=head&hair=studio&preset=asian')
  await legacyCut(page,'Waves');await click('Edit hairstyle')
  await click('Comb')
  const spot=await page.evaluate(()=>{
    const f=window.forma,studio=f.stage.figure.studio
    const p=f.stage.camera.position.clone().fromArray(studio.styled.out,72*35+24).applyMatrix4(studio.root.matrixWorld).project(f.stage.camera)
    const r=f.stage.renderer.domElement.getBoundingClientRect()
    return [r.left+(1+p.x)*r.width/2,r.top+(1-p.y)*r.height/2]
  })
  await page.mouse.move(...spot);await page.mouse.down();await page.mouse.move(spot[0]+43,spot[1]-29,{steps:5})
  assert.ok(await page.evaluate(()=>window.forma.stage.figure.studio.view.motion.image.data.some(x=>x!==0)))
  await page.mouse.up()
  assert.equal(await page.evaluate(()=>window.forma.s.look.groom.edits.length),1)
  await page.evaluate(()=>window.forma.travel(-1))
  assert.equal(await page.evaluate(()=>window.forma.s.look.groom.edits.length),0)
  await page.evaluate(()=>window.forma.travel(1))
  assert.equal(await page.evaluate(()=>window.forma.s.look.groom.edits.length),1)
  await click('Generate')
  assert.equal(await page.getByLabel('Mannequin').count(),0)
  await page.getByLabel('Describe hairstyle').fill('An airy, layered bob')
  await click('Generate 4 options')
  await page.locator('.groom-option').nth(3).waitFor()
  assert.equal(calls.filter(x=>x==='concept').length,4)
  assert.ok(!calls.includes('shape'))
  const choice=page.locator('.groom-option').nth(1)
  await choice.click()
  const expected=await choice.locator('img').getAttribute('src')
  await page.goto(url+'?qa&tab=Style&tool=Hair&focus=head')
  await page.waitForFunction(()=>window.forma?.stage)
  await click('Generate');await click('Review designs (4)')
  await page.locator('.groom-option').nth(3).waitFor()
  assert.equal(await page.locator('.groom-option[aria-pressed=true] img').getAttribute('src'),expected)
  assert.equal(calls.filter(x=>x==='concept').length,4)
  await click('Generate 3D Hair')
  await page.waitForFunction(()=>window.forma.hairPreview?.look.groom.strandOnly===true)
  assert.equal(selected,expected)
  assert.equal(calls.filter(x=>x==='safe-start').length,1)
  assert.ok(!calls.includes('shape')&&!calls.includes('poll'))
  assert.ok(await page.evaluate(()=>!window.forma.stage.figure.studio.source&&window.forma.hairPreview.look.groom.pending===false))
  await click('Apply hairstyle')
  await click('Edit hairstyle')
  assert.equal(await page.getByText('Refit original wig').count(),0)
  // Start a stroke in empty space and sweep over the outermost visible fibers.
  // A guide-only hit test at pointerdown would orbit instead of trimming.
  await click('Cut')
  const [x,y]=await page.evaluate(()=>{
    const {stage}=window.forma,studio=stage.figure.studio
    const rect=stage.renderer.domElement.getBoundingClientRect()
    const {out}=studio.view.fibers,p=stage.camera.position.clone()
    let right=-Infinity,top
    for(let i=0;i<out.length;i+=3){
      p.fromArray(out,i).applyMatrix4(studio.root.matrixWorld).project(stage.camera)
      if(Math.abs(p.y)<.8&&p.x>right){right=p.x;top=p.y}
    }
    return [rect.left+(1+right)*rect.width/2,rect.top+(1-top)*rect.height/2]
  })
  const cuts=()=>page.evaluate(()=>window.forma.s.look.groom.edits.find(e=>e.op==='Scissors')?.cuts)
  await page.mouse.move(x+25,y);await page.mouse.down();await page.mouse.move(x-8,y)
  assert.ok(await page.locator('.groom-blade').isVisible())
  await page.mouse.up()
  const trimmed=await cuts()
  assert.ok(trimmed?.length>0)
  await page.evaluate(()=>window.forma.travel(-1))
  assert.equal(await cuts(),undefined)
  await page.evaluate(()=>window.forma.travel(1))
  assert.deepEqual(await cuts(),trimmed)
  // Round-trip an editable style in memory. No download or assent to terms.
  await page.evaluate(async()=>{
    const {zipSync,strToU8}=await import('/node_modules/fflate/esm/browser.js')
    const {encodeAsset}=await import('/src/hair-studio/import.js')
    const {readStyle}=await import('/src/hair-studio/bake.js')
    const f=window.forma,studio=f.stage.figure.studio
    const data={version:1,groom:f.s.look.groom,color:f.s.look.hairColor}
    const bytes=zipSync({'style.json':strToU8(JSON.stringify(data)),'wig.bin':new Uint8Array(encodeAsset(studio.asset))},{level:1})
    if(!readStyle(bytes).groom.strandOnly)throw Error('Lost the portrait source')
    const {readHairFile,applyStyle}=await import('/src/hair-studio/library.js')
    await applyStyle(f,await readHairFile(new File([bytes],'test.hair')))
  })
  await click('Edit hairstyle')
  const count=await page.evaluate(async()=>{
    const {readProject,bundle}=await import('/src/app/storage.js'),f=window.forma
    const state=await readProject(await bundle(f.snapshot()),f.library)
    await f.setup(state)
    return f.stage.figure.studio.view.fibers.ids.length
  })
  assert.equal(count,20000)
  assert.deepEqual(await cuts(),trimmed)
  console.log({calls,count,brushUndo:true,cutStrands:trimmed.length/2,styleReimport:true,projectRoundtrip:true})
  assert.deepEqual(errors,[])
}catch(e){await page.screenshot({path:dir+'flow-error.png'});console.log(await page.locator('.groom-studio').allTextContents());throw e}finally{await browser.close()}
