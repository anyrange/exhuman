// Run with the development server up. Uses a fresh Chrome context.
import {resolveAsset} from '../../services/epic-paths.mjs'
import {chromium} from 'playwright-core'
import assert from 'node:assert/strict'
import {mkdir} from 'node:fs/promises'

const out='output/playwright/references/'
await mkdir(out,{recursive:true})
const browser=await chromium.launch({channel:'chrome'})
const page=await browser.newPage({viewport:{width:1440,height:900},reducedMotion:'reduce'})
const errors=[]
page.on('pageerror',err=>errors.push(err.message))
const loc=s=>page.locator(s)
const click=s=>loc(s).first().click()
const ready=()=>page.waitForFunction(()=>window.ultrahuman&&!ultrahuman.loading&&document.documentElement.dataset.ready==='true')
const shot=name=>page.screenshot({path:out+name+'.png'})
const upload=async(s,path)=>{
  const f=page.waitForEvent('filechooser')
  await click(s)
  await (await f).setFiles(path)
}
const front='.ref-image[data-angle=Front]'
const current=()=>page.evaluate(()=>ultrahuman.s.attachments.referenceFront)
const loaded=()=>page.waitForFunction(()=>[...document.querySelectorAll('.ref-image img')].every(img=>img.naturalWidth))
async function drag(x,y,dx,dy){
  await page.mouse.move(x,y);await page.mouse.down()
  await page.mouse.move(x+dx,y+dy,{steps:4});await page.mouse.up()
}
async function resize(width,height){
  await page.setViewportSize({width,height})
  const overflow=await page.evaluate(()=>[...document.querySelectorAll('.stage-top,.stage-bottom,.ref-controls,.ref-row,.ref-adjust')].filter(e=>e.clientWidth&&e.scrollWidth>e.clientWidth+1).map(e=>[e.className,e.scrollWidth-e.clientWidth]))
  if(overflow.length)console.log(width,overflow)
  return overflow
}
try{
  await page.goto((process.env.HUMANOIT_URL||'http://127.0.0.1:5848/')+'?qa=1&preset=asian')
  await ready()
  await click('.ref-toggle')
  if(process.env.REF_PROJECT){
    const identity=()=>page.evaluate(()=>{const {attachments,...state}=ultrahuman.snapshot(true);return state})
    await page.waitForFunction(()=>ultrahuman.stage.renderer.domElement.clientHeight===document.querySelector('.viewport').clientHeight)
    const before=await identity()
    await upload('.ref-load',process.env.REF_PROJECT)
    await page.waitForFunction(()=>ultrahuman.s.attachments.referenceFront&&!ultrahuman.loading)
    assert.deepEqual(await identity(),before)
  }else{
    for(const angle of ['Front','Side','Back']){
      await upload('.ref-image[data-angle='+angle+'] .ref-add',resolveAsset('public/thumbs/epic-asian.jpg'))
    }
  }
  await loaded()
  await click('.material [data-id=rig]')
  assert.equal(await loc('.ref-model .rig').count(),3)
  await click('.material [data-id=studio]')
  await page.locator('.toast.show').waitFor({state:'hidden'})
  await shot('comparison')
  const original=await current()
  const image=loc(front+' img'),box=await loc(front).boundingBox()
  const x=box.x+box.width/2,y=box.y+box.height/2
  const bounds=await image.boundingBox()
  await page.mouse.move(x,y);await page.mouse.wheel(0,-400)
  await page.waitForFunction(h=>document.querySelector('.ref-image img').height>h+10,bounds.height)
  const zoomed=await image.boundingBox()
  await drag(x,y,20,-16)
  const pan=await image.boundingBox()
  assert(Math.abs(pan.x-zoomed.x-20)<1&&Math.abs(pan.y-zoomed.y+16)<1)
  const overlay=await loc('.ref-model[data-angle=Front] img').boundingBox()
  assert(Math.abs(overlay.x-pan.x)<1&&Math.abs(overlay.height-pan.height)<1)
  assert.deepEqual(await current(),original)
  await click('.zoom-readout')
  await click('.ref-blend input')
  assert.equal(await loc('.ref-model .ref-layer').first().evaluate(e=>getComputedStyle(e).opacity),'0.5')
  await click('[aria-label="Match front camera"]')
  await click('.ref-camera [data-id=Perspective]')
  await click('[aria-label="Decrease Camera lens"]')
  assert.equal((await current()).camera.focal,67.5)
  const surface=loc('.ref-model[data-angle=Front] img')
  const prior=await surface.boundingBox()
  await drag(600,350,18,-7)
  await page.keyboard.down('Alt')
  await drag(600,350,21,13)
  await page.keyboard.up('Alt')
  await page.waitForFunction(()=>!ultrahuman.pending)
  const settings=(await current()).camera
  assert.equal(settings.ortho,false)
  assert(settings.x>0&&settings.y>0&&settings.yaw<0&&settings.pitch>0)
  assert.deepEqual(await surface.boundingBox(),prior)
  await shot('perspective')
  for(const [width,height] of [[390,844],[320,640],[1440,900]]){
    assert.deepEqual(await resize(width,height),[])
    assert.deepEqual((await current()).camera,settings)
  }
  await click('.ref-camera .primary')
  if(!process.env.REF_PROJECT){
    // Pick through a partially transparent photo after matching a perspective
    // camera. The displayed rig supplies an independent screen position.
    await click('.material [data-id=rig]')
    const calf=await loc('.ref-model[data-angle=Front]').evaluate(cell=>{
      const joint=id=>cell.querySelector('circle[data-joint='+id+']').getBoundingClientRect()
      const a=joint('calf_l'),b=joint('foot_l')
      return [.6*a.x+.4*b.x+a.width/2,.6*a.y+.4*b.y+a.height/2]
    })
    await click('.material [data-id=studio]')
    await click('.finder-toggle')
    await page.mouse.move(...calf)
    await page.getByRole('button',{name:'Calf Params'}).click({timeout:4000})
    assert.equal(await loc('.found-control').getAttribute('data-control'),'13')
    assert.deepEqual((await current()).camera,settings)
    await click('.ref-blend button:last-of-type')
    await page.mouse.click(...calf)
    assert(!await loc('.finder-menu').isVisible())
    await click('.finder-toggle')
  }
  await click('.ref-tabs [data-id=All]')
  assert.equal(await loc('.ref-model[data-angle=Side] .ref-lens span').textContent(),'Ortho')
  await click('.top-save');await ready()
  await page.reload();await ready()
  await click('.ref-toggle');await loaded()
  assert.deepEqual((await current()).camera,settings)
  await click('[aria-label="Match front camera"]')
  await click('[aria-label="Reset reference camera"]')
  assert.deepEqual(await current(),original)
  await click('.ref-camera .primary')
  await click('.ref-tabs [data-id=All]')
  await click(front+' .ref-align')
  await drag(x+30,y-105,14,17)
  await page.waitForFunction(()=>!ultrahuman.pending)
  assert.notEqual((await current()).x,original.x)
  await click('[aria-label="Mirror reference"]')
  assert.equal((await current()).flip,!original.flip)
  await click('[aria-label^=Undo]');await ready()
  assert.equal((await current()).flip,original.flip)
  await click('[aria-label^=Undo]');await ready()
  assert.deepEqual(await current(),original)
  let overflows=[]
  for(const [w,h] of [[1280,720],[1024,768],[800,600],[390,844],[320,640],[700,375]]){
    overflows.push(...await resize(w,h))
    if(w===390)await shot('mobile')
  }
  await resize(1440,900)
  await click('.ref-adjust .primary')
  await click('.ref-tabs [data-id=All]')
  await click('.top-save');await ready()
  await page.reload();await ready()
  await click('.ref-toggle');await loaded()
  assert.deepEqual(await current(),original)
  await click('[aria-label="Remove front reference"]')
  assert.equal(await current(),undefined)
  await click('[aria-label^=Undo]');await ready();await loaded()
  assert.deepEqual(await current(),original)
  await click('.ref-toggle')
  assert(await loc('.pg-nav-mode').isVisible())
  assert.deepEqual(errors,[])
  assert.deepEqual(overflows,[])
  console.log('References passed — camera matching, linked navigation, crossfade, alignment, undo, resize, save, reload, removal and exit')
}catch(e){await shot('failure');console.log(errors);throw e}finally{await browser.close()}
