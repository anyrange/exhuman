import {chromium} from 'playwright-core'
import assert from 'node:assert/strict'
import {mkdirSync,writeFileSync,readFileSync} from 'node:fs'

const base=process.env.HUMANOIT_URL||'http://127.0.0.1:5848'
const dir='output/playwright/eyes/controls'
mkdirSync(dir,{recursive:true})
const browser=await chromium.launch({channel:'chrome'})
try{
  const page=await browser.newPage({viewport:{width:1440,height:840}})
  page.setDefaultTimeout(5500)
  const errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  page.on('console',m=>{if(m.type()==='error')errors.push(m.text())})
  const click=name=>page.getByRole('button',{name,exact:true}).click()
  const shot=name=>page.screenshot({path:dir+'/'+name+'.png'})
  async function drag(){
    const target=page.locator('.gaze-target')
    await target.scrollIntoViewIfNeeded()
    const {x,y,width:w,height:h}=await target.boundingBox()
    await page.mouse.move(x+w/2,y+h/2)
    await page.mouse.down()
    await page.mouse.move(x+w*.71,y+h*.39,{steps:5})
    await page.mouse.up()
    const read=()=>page.evaluate(()=>window.faceStudio?.document.head.expression??window.forma.s.head.expression)
    const end=await read()
    assert.ok(end.lookX<-.4&&end.lookY>.2,JSON.stringify(end))
    await target.press('ArrowUp')
    assert.ok((await read()).lookY>end.lookY)
    await target.press('Home')
    assert.equal((await read()).lookX,0)
    assert.equal((await read()).lookY,0)
  }
  await page.goto(base+'/face-lab.html?region=Eyes')
  await page.waitForFunction(()=>!!window.faceStudio)
  await drag()
  await click('Left')
  await click('Frame left eye')
  assert.equal(await page.evaluate(()=>window.faceStudio.stage.view.x),-32)
  await click('Deep set')
  const side=()=>page.evaluate(()=>window.faceStudio.document.head.anatomy)
  assert.equal((await side()).left.globeDepth,-68)
  assert.ok(!(await side()).right?.globeDepth)
  await page.locator('#undo').click()
  assert.ok(!(await side())?.left?.globeDepth)
  await click('Both')
  await click('Defined rim')
  await click('Frame eyes')
  await page.locator('.gaze-target').press('Shift+ArrowRight')
  await shot('editor')
  await click('Pose')
  for(const label of ['Relax upper lids','Lift lower lids','Raise cheeks']){
    const field=page.getByLabel(label+' value',{exact:true})
    await field.fill('.14')
    await field.press('Enter')
  }
  const expression=await page.evaluate(()=>window.faceStudio.document.head.expression)
  for(const key of ['lidRelax','lidRaise','cheekRaise'])assert.equal(expression[key],.14)
  const shots=[
    ['straight','',{}],
    ['hooded','Hooded',{lookX:-.42,lookY:.14}],
    ['deep','Deep set',{lookX:.38,lookY:.14}],
    ['awake','Wide awake',{}],
    ['relaxed','Relaxed lids',{lidRelax:.23}],
    ['soft','Soft lids',{lookX:-.22,lidRaise:.22,cheekRaise:.31}],
    ['rim','Defined rim',{lookX:.12,lookY:-.05}],
    ['blink','Wide awake',{blink:1}],
    ['side','Defined rim',{lookX:-.5,lookY:.15}],
  ]
  for(const [key,preset,expression] of shots){
    const png=await page.evaluate(async({preset,expression,key})=>{
      const {regionalPresets}=await import('/src/precision/region-presets.js')
      const {stage,document:doc}=window.faceStudio
      const values=regionalPresets.Eyes[preset]??{}
      Object.assign(doc.head,{preset:'ue:Aera',expression,anatomy:{left:values,right:values}})
      Object.assign(doc.look,{eyeColor:'#577f7a',eyeVeins:47,eyeVesselReach:80,eyePupil:32,eyeWetness:67})
      Object.assign(stage.view,{height:35,x:-32,y:-9,yaw:0})
      if(key==='side')Object.assign(stage.view,{height:28,x:-9,yaw:.45})
      stage.fit(doc)
      stage.render()
      return stage.canvas.toDataURL()
    },{preset,expression,key})
    writeFileSync(dir+'/'+key+'.png',Buffer.from(png.split(',')[1],'base64'))
  }
  await page.goto(base+'/editor.html?preset=asian&tab=Face&tool=Expression&focus=head&qa')
  await page.waitForFunction(()=>!!window.forma)
  await drag()
  await click('Center gaze')
  await shot('expression')
  await page.goto(base+'/editor.html?preset=asian&tab=Face&tool=Shape&focus=head&qa')
  await page.waitForFunction(()=>!!window.forma)
  const spacing=page.getByRole('slider',{name:'Globe spacing',exact:true})
  await click('Eyes & lids')
  await spacing.press('ArrowRight')
  const pair=await page.evaluate(()=>window.forma.s.head.anatomy)
  assert.equal(pair.left.globeOut,.5)
  assert.equal(pair.right.globeOut,.5)
  await shot('shape')
  await page.getByRole('group',{name:'Edit eyes'}).getByRole('button',{name:'Left'}).click()
  await spacing.press('ArrowRight')
  assert.deepEqual(await page.evaluate(()=>[forma.s.head.anatomy.left.globeOut,forma.s.head.anatomy.right.globeOut]),[1,.5])
  await click('Motion')
  assert.ok(await page.locator('.gaze-target').isVisible())
  assert.equal(page.context().pages().length,1)
  await drag()
  assert.deepEqual(errors,[])
  console.log('Both gaze pads, undo, per-side presets, muscle poses and linked globe adjustments passed')
  const labels={straight:'Neutral',hooded:'Hooded · glance right',deep:'Deep set · glance left',awake:'Wide awake',relaxed:'Relaxed upper lid',soft:'Lower lid and cheek lift'}
  const cells=Object.entries(labels).map(([key,label])=>`<figure><img src="data:image/png;base64,${readFileSync(dir+'/'+key+'.png').toString('base64')}"><figcaption>${label}</figcaption></figure>`).join('')
  await page.setViewportSize({width:1196,height:810})
  await page.setContent(`<style>body{background:#211d1a;margin:16px;display:grid;grid-template-columns:repeat(3,1fr);gap:12px;color:#f3dfcc;font:500 16px system-ui}figure{margin:0}img{width:380px;height:335px;object-fit:cover;display:block;border-radius:7px}figcaption{padding:10px 2px}</style>${cells}`)
  await shot('poses')
}finally{await browser.close()}
