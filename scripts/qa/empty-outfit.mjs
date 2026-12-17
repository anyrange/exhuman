// Check the master switch and the rendered surface in an isolated project.
import {chromium} from 'playwright-core'
import assert from 'node:assert/strict'

const browser=await chromium.launch({channel:'chrome'})
try{
  const page=await browser.newPage({viewport:{width:1440,height:940}})
  const errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  page.on('console',m=>{if(m.type()==='error')errors.push(m.text().slice(0,500))})
  page.setDefaultTimeout(12000)
  const ready=()=>page.waitForFunction(()=>window.humanoit&&!humanoit.loading&&document.documentElement.dataset.ready==='true',null,{timeout:60000})
  const url=new URL('?preset=asian&tab=Clothing&motion=off&qa=1',process.env.HUMANOIT_URL||'http://127.0.0.1:5848/')
  await page.goto(url.href)
  await ready()
  const panel=page.locator('.garment-inspector')
  const click=name=>panel.getByRole('button',{name,exact:true}).click()
  const box=page.getByRole('checkbox',{name:'Show clothing',exact:true})
  const toggle=()=>page.locator('.show-clothes').click()
  const check=async(disabled,checked)=>{
    assert.equal(await box.isDisabled(),disabled)
    assert.equal(await box.isChecked(),checked)
    const render=await page.evaluate(()=>{
      const {stage}=humanoit,u=stage.figure.surface.uniforms
      return {base:u.baseLayer.value,training:'teeMode' in u||'shortHem' in u,clothing:stage.look.clothing}
    })
    assert.deepEqual(render,{base:!checked,training:false,clothing:checked})
    if(disabled)assert.equal(await panel.getByRole('button',{name:'Show clothing',exact:true}).count(),0)
  }
  const pixels=()=>page.evaluate(()=>humanoit.stage.renderer.domElement.toDataURL())
  assert.equal(await panel.getByLabel('Base outfit').count(),0)
  await check(false,true)
  await toggle()
  await check(false,false)
  const off=await pixels()
  await toggle()
  await check(false,true)
  const names=await panel.locator('.garment-title').evaluateAll(els=>els.filter(e=>e.closest('.garment-pick')).map(e=>e.textContent))
  assert(names.length>0)
  for(const name of names)await click('Hide '+name)
  await check(true,false)
  assert.ok(await pixels()===off,'Hiding all layers should match master visibility off')
  await panel.locator('.garment-layers').getByRole('button',{name:'Show '+names[0],exact:true}).click()
  await check(false,true)
  await click(names[0])
  await click('Remove garment')
  await check(true,false)
  for(const name of names.slice(1)){
    await click(name)
    await click('Remove garment')
  }
  await check(true,false)
  assert.equal(await panel.locator('.garment-layer').count(),0)
  assert.ok(await pixels()===off,'An empty outfit should match master visibility off')
  // A legacy file may still request Training with no garment data.
  await page.evaluate(()=>humanoit.edit(s=>{
    delete s.wardrobe
    Object.assign(s.look,{clothing:true,style:'sport',top:'#ff0000',shorts:'#00ff00'})
  },'commit',{panel:true}))
  await check(true,false)
  assert.ok(await pixels()===off,'Legacy Training colors leaked onto the body')
  await page.evaluate(()=>humanoit.edit(s=>{s.look.head='scarf'},'commit',{panel:true}))
  await check(false,true)
  await toggle()
  await check(false,false)
  await page.evaluate(()=>humanoit.edit(s=>{s.look.head='none'},'commit',{panel:true}))
  await check(true,false)
  await click('Add garment')
  await click('Add Satin garter')
  await check(false,true)
  await click('Remove garment')
  await check(true,false)
  for(const [dir,empty] of [[-1,false],[1,true]]){
    await page.evaluate(d=>humanoit.travel(d),dir)
    await ready()
    await check(empty,!empty)
  }
  assert.deepEqual(errors,[])
  console.log('Passed toggle, hidden layers, empty outfit, legacy colors and headwear, add, remove, undo and redo.')
}finally{await browser.close()}
