// Start the local editor, then run CLOTH_DRAFT=1 node --test tests/clothing/draft-browser.test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import {chromium} from 'playwright-core'

if(process.env.CLOTH_DRAFT==='1')test('Edit and undo garment pattern changes on the fitted Petite body',async()=>{
  const browser=await chromium.launch({channel:'chrome',headless:true})
  try{
    const page=await browser.newPage({viewport:{width:1580,height:990}}),errors=[]
    page.on('pageerror',e=>errors.push(e.message))
    const base=process.env.HUMANOIT_URL||'http://127.0.0.1:5848/'
    await page.goto(new URL('?preset=asian&pose=asianFitted&tab=Style&tool=Clothing',base).href,{waitUntil:'domcontentloaded'})
    await page.waitForFunction(()=>!!window.ultrahuman)
    assert.deepEqual(await page.evaluate(()=>[window.ultrahuman.s.preset,window.ultrahuman.s.pose]),['asian','asianFitted'])
    const pane=page.locator('.draft-pane')
    const click=(name,location=pane)=>location.getByRole('button',{name,exact:true}).click()
    const edge=(panel,i,t=.5)=>page.evaluate(([id,index,t])=>{
      const path=document.querySelector('.draft-edge[data-panel="'+id+'"][data-edge="'+index+'"]')
      const pt=path.getPointAtLength(t*path.getTotalLength()).matrixTransform(path.getScreenCTM())
      return [pt.x,pt.y]
    },[panel,i,t])
    const hit=async(...args)=>page.mouse.click(...await edge(...args))
    const pattern=()=>page.evaluate(()=>window.ultrahuman.s.wardrobe.items[0].pattern)
    const fabrics=()=>page.evaluate(()=>Object.fromEntries(Object.entries(window.ultrahuman.s.wardrobe.items[0].regions).map(([id,r])=>[id,r.fabric])))
    const fill=async(name,v)=>{
      const field=pane.getByRole('spinbutton',{name})
      await field.fill(String(v));await field.press('Enter')
    }
    await click('Add garment',page)
    await click('Add Knife-pleated skirt',page)
    await click('Pattern',page.locator('.garment-controls'))
    await pane.waitFor()
    await hit('front',0)
    await fill('Edge length in millimetres',395)
    assert.equal((await pattern()).panels[0].points[1].x-(await pattern()).panels[0].points[0].x,395)
    await click('Split')
    assert.equal((await pattern()).panels[0].points.length,7)
    await page.keyboard.press('Control+z')
    await page.waitForFunction(()=>window.ultrahuman.s.wardrobe.items[0].pattern.panels[0].points.length===6)
    await page.waitForFunction(()=>!window.ultrahuman.loading)
    await click('Sew')
    await hit('front',3);await hit('back',3)
    const seams=(await pattern()).seams
    assert.equal(seams.length,5)
    await click('Flip')
    assert.equal((await pattern()).seams[4].b.start,seams[4].b.end)
    await fill('Seam A From percent',15)
    const sewn=pane.getByRole('button',{name:'Sewn',exact:true,pressed:true})
    await sewn.click()
    assert.equal((await pattern()).seams[4].strength,0)
    await pane.getByRole('button',{name:'Open',exact:true,pressed:false}).click()
    const seam=(await pattern()).seams[4]
    assert.equal(seam.a.start,.15)
    assert.equal(seam.strength,1)
    assert.ok(await sewn.isVisible())
    await click('Remove seam')
    await click('Cut')
    await click('Front',page.locator('.garment-regions'))
    await page.locator('.garment-fabric select').selectOption('satin')
    assert.deepEqual(await fabrics(),{whole:'woven',front:'satin',back:'woven'})
    await hit('front',0);await hit('front',3)
    const cut=await pattern()
    assert.equal(cut.panels.length,3)
    assert.equal(cut.seams.length,4)
    assert.equal((await fabrics())[cut.panels[2].id],'satin')
    await click('Mirror')
    const mirror=await pattern()
    assert.equal(mirror.panels.length,4)
    assert.equal((await fabrics())[mirror.panels[3].id],'satin')
    await page.locator('.garment-fabric select').selectOption('denim')
    assert.equal((await fabrics())[cut.panels[2].id],'satin')
    await click('Delete panel and its seams')
    assert.equal((await pattern()).panels.length,3)
    await click('Draw')
    const svg=pane.locator('.draft-svg')
    for(const [x,y] of [[25,30],[112,30],[112,116],[25,116]])await svg.click({position:{x,y}})
    // The drawing area can resize as the controls change. Close at the rendered first corner.
    const start=await svg.locator('polyline').last().evaluate(line=>{
      const point=line.getPointAtLength(0).matrixTransform(line.getScreenCTM())
      return [point.x,point.y]
    })
    await page.mouse.click(...start)
    const panels=(await pattern()).panels
    assert.equal(panels.length,4)
    const piece=panels.at(-1)
    assert.equal(piece.points.length,4)
    await fill('Panel width in millimetres',225)
    const shape=(await pattern()).panels.at(-1)
    assert.ok(Math.abs(shape.points[1].x-shape.points[0].x-225)<1e-6)
    await click('Pin');await hit(piece.id,0)
    assert.equal((await pattern()).panels.at(-1).points[0].pin,true)
    await click('Curve')
    const [x,y]=await edge(piece.id,2)
    await page.mouse.move(x,y);await page.mouse.down()
    await page.mouse.move(x,y+15,{steps:4});await page.mouse.up()
    assert.ok(Number.isFinite((await pattern()).panels.at(-1).points[2].cx))
    await click('Close pattern')
    assert.ok(await pane.isHidden())
    assert.deepEqual(errors,[])
  }finally{await browser.close()}
})
