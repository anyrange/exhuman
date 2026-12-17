// Use a fresh profile. Optionally pass a local project URL to exercise a saved outfit.
import {chromium} from 'playwright-core'
import assert from 'node:assert/strict'

const browser=await chromium.launch({channel:'chrome'})
try{
  const page=await browser.newPage({viewport:{width:1440,height:900}})
  const errors=[]
  page.on('pageerror',e=>{errors.push(e.message);console.error(e)})
  page.on('console',m=>{if(m.type()==='error')errors.push(m.text().slice(0,400))})
  const button=name=>page.getByRole('button',{name,exact:true})
  const url=new URL('?qa=1&preset=asian&pose=asianFitted&tab=Style&tool=Clothing&motion=off',process.env.HUMANOIT_URL||'http://127.0.0.1:5848/')
  await page.goto(url.href,{waitUntil:'domcontentloaded'})
  const ready=()=>page.waitForFunction(()=>window.forma&&!forma.loading)
  await ready()
  if(process.argv[2]){
    await page.evaluate(async path=>{
      const response=await fetch(path)
      if(!response.ok)throw Error('Missing project')
      await forma.importAny(new File([await response.blob()],'current.ultrahuman'))
    },process.argv[2])
  }else{
    for(const name of ['Foldover sweater','Knife-pleated skirt','Sheer tights']){
      await button('Add garment').click()
      await button('Add '+name).click()
    }
  }
  await page.locator('nav').getByRole('button',{name:'Body',exact:true}).click()
  await ready()

  const wardrobe=()=>page.evaluate(()=>JSON.stringify(forma.s.wardrobe))
  const original=await wardrobe()
  const expected=JSON.parse(original).items.filter(i=>i.visible).map(i=>i.name).sort()
  assert.ok(expected.length>=3)
  const visible=()=>page.evaluate(()=>{
    const {stage}=forma,preview=stage.model.preview
    const names=new Set()
    stage.figure.group.traverseVisible(node=>{
      if(!node.isMesh)return
      const garment=node.parent?.userData.ultrahumanGarment
      if(garment)names.add(garment.name)
      if(node.parent===preview?.group)names.add(node.name)
    })
    return [...names].sort()
  })
  const toggle=async on=>{
    await page.locator('.show-clothes').click()
    assert.deepEqual(await visible(),on?expected:[])
    assert.equal(await page.evaluate(()=>forma.motion.baking),false)
    assert.ok(await wardrobe()===original,'Visibility changed the outfit')
  }
  const dynamic=async()=>{
    await button('Dynamic').click()
    await page.waitForFunction(()=>!forma.motion.dynamic||forma.motion.playing&&!forma.motion.baking&&!!forma.stage.model.preview,null,{timeout:180000})
    assert.ok(await page.evaluate(()=>forma.motion.dynamic),errors.join('\n')||'Dynamic stopped during baking')
  }

  assert.deepEqual(await visible(),expected)
  await toggle(false)
  await toggle(true)
  await dynamic()
  assert.deepEqual(await visible(),expected)
  await toggle(false)
  await toggle(true)
  await toggle(false)
  await button('Dynamic').click()
  await dynamic()
  assert.deepEqual(await visible(),[])
  await toggle(true)
  await button('Undo (⌘Z)').click()
  await ready()
  assert.deepEqual(await visible(),[])
  await button('Redo (⇧⌘Z)').click()
  await ready()
  assert.deepEqual(await visible(),expected)
  // No animation tick can mask a missed redraw on the checkbox event.
  await page.evaluate(()=>forma.motion.pause())
  await toggle(false)
  await toggle(true)
  await button('Dynamic').click()
  assert.deepEqual(await visible(),expected)
  assert.deepEqual(errors,[])
  console.log('Restored in still and Dynamic previews, hidden start and undo/redo:',expected)
}finally{await browser.close()}
