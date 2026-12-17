import {chromium} from 'playwright-core'
import {mkdir} from 'node:fs/promises'
import assert from 'node:assert/strict'
const root='output/playwright/outfits'
await mkdir(root,{recursive:true})
const b=await chromium.launch({channel:'chrome'})
try{
  const p=await b.newPage({viewport:{width:1500,height:1020}})
  const errors=[]
  p.on('pageerror',e=>{errors.push(e.message);console.log(e.message.slice(0,200))})
  p.on('console',m=>{if(m.type()==='error')console.log(m.text().slice(0,180))})
  const button=name=>p.getByRole('button',{name,exact:true})
  const click=name=>button(name).click({timeout:8000})
  const ready=()=>p.waitForFunction(()=>window.forma&&!forma.loading&&document.documentElement.dataset.ready==='true',null,{timeout:60000})
  await p.goto('http://127.0.0.1:5848/?preset=asian&pose=asianFitted&tab=Style&tool=Clothing&qa=1',{waitUntil:'domcontentloaded'})
  await ready()
  for(const name of ['Sheer tights','Knife-pleated skirt','Foldover sweater']){
    await click('Add garment')
    await click('Add '+name)
  }
  // An older project may still contain a hidden jacket.
  await p.evaluate(async()=>{
    const {addGarment}=await import('/src/clothing/wardrobe.js')
    forma.edit(s=>{
      const id=s.wardrobe.selected
      addGarment(s.wardrobe,'jacket',{visible:false})
      s.wardrobe.selected=id
    },'commit',{panel:true})
  })
  for(const kind of ['sweater','jacket']){
    if(kind==='jacket')await click('Wear Ribbon jacket instead')
    const wait=p.waitForResponse(r=>r.url().endsWith('/api/clothing/bake'))
    await p.locator('.garment-bake').getByRole('button',{name:'Bake drape'}).click()
    const response=JSON.parse((await (await wait).text()).trim().split('\n').at(-1))
    console.log(kind,response.stats||response.error)
    await p.waitForFunction(()=>!forma.clothing.baking)
    assert.equal(await p.evaluate(()=>forma.clothing.baked(forma.s.wardrobe.selected)),true)
  }
  await click('Library')
  await click('Save outfit to library')
  await p.getByLabel('Outfit name',{exact:true}).fill('Both tops')
  await click('Save outfit')
  await button('Wear outfit · Both tops').waitFor()
  await p.locator('.outfit-library').screenshot({path:root+'/library.png'})
  await p.evaluate(()=>forma.save())
  await ready()
  await p.goto("http://127.0.0.1:5848/?tab=Style&tool=Clothing&qa=1",{waitUntil:'domcontentloaded'})
  await ready()
  await click('Library')
  await button('Wear outfit · Both tops').waitFor()
  const recent=()=>p.locator('.outfit-library .outfit-grid').last().locator('.outfit-tile').count()
  assert.equal(await recent(),2)
  await click('Wear outfit · Both tops')
  assert.equal(await p.evaluate(()=>forma.clothing.baked(forma.s.wardrobe.selected)),true)
  await click('Wear Foldover sweater instead')
  assert.equal(await p.evaluate(()=>forma.clothing.baked(forma.s.wardrobe.selected)),true)
  await p.evaluate(()=>forma.save(true))
  await ready()
  await click('Library')
  await button('Wear outfit · Both tops').waitFor()
  assert.equal(await recent(),2)
  assert.deepEqual(errors,[])
  console.log('PASS')
}finally{await b.close()}
