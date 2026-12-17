// Run against the dev server, or set HUMANOIT_URL for a built preview.
import {chromium} from 'playwright-core'
import assert from 'node:assert/strict'
import {mkdir} from 'node:fs/promises'

const browser=await chromium.launch({channel:'chrome'})
const page=await browser.newPage({viewport:{width:1440,height:900},reducedMotion:'reduce',hasTouch:true})
const url=process.env.HUMANOIT_URL||'http://127.0.0.1:5848/'
const out='output/playwright/'
await mkdir(out,{recursive:true})
const errors=[]
page.on('pageerror',e=>{errors.push(e.message);console.error(e)})
const menu=page.locator('.finder-menu')
const toggle=page.getByRole('button',{name:'Find controls',exact:true})
const state=()=>page.evaluate(()=>JSON.stringify([ultrahuman.s,ultrahuman.undo.length,ultrahuman.view.save()]))
async function start(query){
  await page.goto(url+'?qa&'+query)
  await page.waitForFunction(()=>window.ultrahuman&&document.documentElement.dataset.ready)
  page.setDefaultTimeout(4000)
}
async function point(a,b=a,t=0,angle=null){
  return page.evaluate(([a,b,t,angle])=>{
    const {stage,body,model}=ultrahuman
    const element=angle?document.querySelector('.ref-model[data-angle="'+angle+'"]'):stage.renderer.domElement
    const {x,y,width,height}=element.getBoundingClientRect()
    const camera=angle?ultrahuman.dom.references.surface(element).camera:stage.camera
    const pos=k=>{
      const v=stage.camera.position.clone()
      if(typeof k==='number')return v.fromArray(model.positions,k*3)
      const i=body.jointNames.indexOf(k)
      if(i<0)throw Error('Unknown joint '+k)
      return v.fromArray(model.joints,i*3)
    }
    const p=pos(a).lerp(pos(b),t).project(camera)
    return [x+width*(p.x+1)/2,y+height*(1-p.y)/2]
  },[a,b,t,angle])
}
async function hover(coords,key){
  await page.mouse.move(...coords)
  await page.locator('.finder-menu[data-key="'+key+'"]').waitFor()
  const {x,y,width,height}=await menu.boundingBox()
  const r=await page.locator('.viewport').boundingBox()
  assert(x>=r.x&&y>=r.y&&x+width<=r.x+r.width+1&&y+height<=r.y+r.height+1)
}
async function jump(label,id,tab='Body',sub='Params'){
  const choice=menu.getByRole('button',{name:label,exact:true})
  const {x,y,width,height}=await choice.boundingBox()
  await page.mouse.move(x+width/2,y+height/2,{steps:12})
  await choice.click()
  await menu.waitFor({state:'hidden'})
  assert(await page.locator('.inspector .property-title').count())
  assert.deepEqual(await page.evaluate(()=>{
    const row=document.activeElement.closest('.found-control')
    if(!row)return null
    const rect=row.getBoundingClientRect(),bounds=row.closest('.fields').getBoundingClientRect()
    return [ultrahuman.tab,ultrahuman.sub,row.dataset.control,document.activeElement.type,rect.top>=bounds.top-1&&rect.bottom<=bounds.bottom+1]
  }),[tab,sub,String(id),'range',true])
}
async function checkReferenceFinder(){
  const click=selector=>page.locator(selector).click()
  const percent=()=>page.locator('.zoom-readout').textContent()
  const calf=()=>point('calf_l','foot_l',.4,'Front')
  const shared=await page.locator('.stage-bottom :is(.zoom,.finder-toggle,.material,.fit)').elementHandles()
  const checkShared=async()=>{
    assert.equal(shared.length,4)
    for(const node of shared)assert(await node.evaluate(el=>el.isConnected&&el.offsetWidth>0))
  }
  await click('.ref-toggle')
  await click('.ref-tabs [data-id=Front]')
  await checkShared()
  await page.keyboard.press('i')
  assert.equal(await percent(),'100%')
  await click('[aria-label="Zoom in"]')
  assert.equal(await percent(),'118%')
  await page.mouse.move(425,320)
  await page.mouse.down()
  await page.mouse.move(463,254,{steps:4})
  await page.mouse.up()
  const pos=await calf()
  await hover(pos,'calf')
  await page.screenshot({path:out+'finder-front.png'})
  await jump('Calf Params',13)
  assert.deepEqual(await calf(),pos)
  await page.screenshot({path:out+'finder-front-highlight.png'})
  await page.keyboard.press('Escape')
  assert.equal(await toggle.getAttribute('aria-pressed'),'false')
  assert.equal(await page.locator('.ref-tabs [aria-pressed=true]').textContent(),'Front')
  await page.keyboard.press('f')
  assert.equal(await percent(),'100%')
  await click('.ref-tabs [data-id=All]')
  await toggle.click()
  // Exercise all cameras in a single render, using the drawn rig as an
  // independent record of the pixel coordinates of the leg in each cell.
  await click('.material [data-id=rig]')
  for(const angle of ['Front','Side','Back']){
    const coords=await page.locator('.ref-model[data-angle='+angle+']').evaluate(el=>{
      const a=el.querySelector('circle[data-joint=calf_l]').getBoundingClientRect()
      const b=el.querySelector('circle[data-joint=foot_l]').getBoundingClientRect()
      return [.6*a.x+.4*b.x+a.width/2,.6*a.y+.4*b.y+a.height/2]
    })
    await hover(coords,'calf')
    await jump('Calf Params',13)
  }
  await click('.material [data-id=studio]')
  await page.mouse.move(...await calf())
  await page.mouse.wheel(0,-200)
  await page.waitForFunction(()=>document.querySelector('.zoom-readout').textContent==='Mixed')
  await click('.zoom-readout')
  assert.equal(await percent(),'100%')
  await click('.ref-tabs [data-id=Front]')
  await page.touchscreen.tap(...await calf())
  await jump('Shin length Sculpt','calfLength','Body','Sculpt')
  // An inspector jump across tabs must leave the body reference in place.
  await hover(await point(2931,2931,0,'Front'),'nose')
  await jump('Nostril width Face','noseWidth','Face','Shape')
  assert(await page.locator('.ref-tabs [data-id=All]').isVisible())
  assert.equal(await page.locator('.ref-tabs [aria-pressed=true]').textContent(),'Front')
  await click('.mode[aria-label=Face]')
  await click('.ref-tabs [data-id=Front]')
  await hover(await point(2931,2931,0,'Front'),'nose')
  await jump('Nostril width Face','noseWidth','Face','Shape')
  await click('.ref-toggle')
  await checkShared()
  assert.equal(await toggle.getAttribute('aria-pressed'),'true')
  await toggle.click()
}
try{
  await start('preset=asian')
  const calf=await point('calf_l','foot_l',.4)
  await page.mouse.move(...calf)
  assert(!await menu.isVisible())
  const before=await state()
  await page.getByRole('searchbox',{name:'Filter controls'}).fill('neck')
  await toggle.click()
  await hover(calf,'calf')
  await page.screenshot({path:out+'finder-calf.png'})
  await jump('Calf Params',13)
  await page.screenshot({path:out+'finder-highlight.png'})
  assert.equal(await state(),before)
  await page.keyboard.press('Escape')
  assert.equal(await toggle.getAttribute('aria-pressed'),'false')
  await page.keyboard.press('i')
  await hover(calf,'calf')
  await jump('Shin length Sculpt','calfLength','Body','Sculpt')
  await hover(await point('calf_l'),'knee')
  await jump('Knee Params',12)
  await hover(await point('thigh_l','calf_l',.47),'thigh')
  await jump('Thigh fullness Glutes','adductor')
  assert.equal(await state(),before)
  await page.mouse.click(...calf)
  await page.mouse.move(310,330)
  await page.waitForTimeout(270)
  await jump('Inseam Params',6)
  const initialWidth=await page.locator('.stage').evaluate(el=>el.clientWidth)
  await page.getByRole('button',{name:'Toggle inspector'}).click()
  await page.waitForFunction(width=>ultrahuman.stage.renderer.domElement.clientWidth>width,initialWidth)
  await hover(await point('calf_l','foot_l',.4),'calf')
  await jump('Calf Params',13)
  await page.waitForFunction(width=>ultrahuman.stage.renderer.domElement.clientWidth<=width,initialWidth)
  await page.evaluate(()=>ultrahuman.focus('head',false))
  await hover(await point(2931),'nose')
  await jump('Nostril width Face','noseWidth','Face','Shape')
  await hover(await point(9293),'eye')
  await jump('Eye size Eyes','eyeSize','Eyes','Shape')
  await page.evaluate(()=>ultrahuman.focus('full',false))
  await hover(await point('foot_l'),'ankle')
  await jump('Ankle width Feet','ankles','Feet','Shape')
  await hover(await point('hand_l','middle_01_l',.46),'thumb')
  await jump('Tip taper Hands','thumbTaper','Hands','Shape')
  await page.evaluate(()=>ultrahuman.view.orient('back',false))
  await hover(await point('hand_l','middle_01_l',.46),'hand')
  await jump('Hand size Hands','hands','Hands','Shape')
  await page.evaluate(()=>{ultrahuman.focus('full',false);ultrahuman.toggleProjection();ultrahuman.view.orient('back',false)})
  await hover(await point('calf_r','foot_r',.4),'calf')
  await jump('Calf Params',13)
  await page.setViewportSize({width:390,height:844})
  await page.waitForFunction(()=>ultrahuman.stage.renderer.domElement.clientWidth<390)
  await page.touchscreen.tap(...await point('calf_l','foot_l',.4))
  await menu.waitFor()
  await jump('Calf Params',13)
  await page.setViewportSize({width:1440,height:900})
  await start('preset=asian&motion=off')
  await checkReferenceFinder()
  await start('engine=momentum')
  await toggle.click()
  const {knee,ankleInner}=await page.evaluate(()=>ultrahuman.body.landmarks.left)
  const leg=await point(knee,ankleInner,.45)
  await hover(leg,'calf')
  await jump('Calves Params','calves')
  assert.deepEqual(errors,[])
  console.log('Control finder passed')
}catch(error){
  console.error(await menu.textContent())
  await page.screenshot({path:out+'finder-error.png'})
  throw error
}finally{
  await browser.close()
}
