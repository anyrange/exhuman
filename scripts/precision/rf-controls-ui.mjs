import {chromium} from 'playwright-core'
import {mkdirSync} from 'node:fs'
import assert from 'node:assert/strict'
const output='output/playwright/rig-fit/'
mkdirSync(output,{recursive:true})
const browser=await chromium.launch({channel:'chrome'})
try{
 const page=await browser.newPage({viewport:{width:1460,height:1020}})
 const errors=[]
 page.on('pageerror',e=>{console.error(e);errors.push(e.message)})
 page.setDefaultTimeout(35000)
 const wait=()=>page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(true)))))
 const get=()=>page.evaluate(()=>window.faceStudio?.document.head??window.forma.s.head)
 const panel=page.locator('.face-balance')
 const click=name=>panel.getByRole('button',{name,exact:true}).click()
 const set=async(input,value)=>{
   await input.evaluate((e,x)=>{e.value=x;e.dispatchEvent(new Event('input',{bubbles:true}));e.dispatchEvent(new Event('change',{bubbles:true}))},value)
   await wait()
 }
 const mask=()=>page.locator('.rf-mask').getAttribute('transform')
 const dots=()=>page.locator('.balance-live').innerHTML()
 const url=process.env.HUMANOIT_URL||'http://127.0.0.1:5848/'
 for(const studio of [false,true]){
  const name=studio?'lab':'editor'
  const path=studio?'face-lab.html?tab=Shape':'editor.html?preset=asian&tab=Face&tool=Shape&focus=head'
  await page.goto(url+path+'&balance=guides&motion=off')
  await page.waitForSelector('.rf-mask')
  if(!studio&&await page.locator('.pg-nav-mode').innerText()==='Persp')await page.locator('.pg-nav-mode').click()
  await page.waitForTimeout(530)
  const initial=await get(),before=await dots(),frame=await mask()
  await page.screenshot({path:output+name+'-before.png'})
  await set(panel.getByLabel('Balance Strength'),100)
  if(!studio){
    await click('Fit RF');await click('Cancel');await wait()
    assert.deepEqual(initial,await get())
  }
  await click('Fit RF');await wait()
  await panel.getByLabel('Balance Blend').waitFor()
  await wait()
  const after=await dots()
  console.log(name,await panel.locator('.bal-info').first().innerText(),await panel.locator('.bal-note').innerText())
  assert.deepEqual(initial,await get())
  assert.notEqual(after,before)
  assert.equal(frame,await mask())
  await page.screenshot({path:output+name+'-full.png'})
  if(!studio){
    await panel.getByText('Mask alignment').click()
    await click('Show gaps');await wait()
    assert.equal(await page.locator('.brow-edge').count(),0)
    await page.screenshot({path:output+'brow-gaps.png'})
    await click('Show gaps')
    await panel.getByText('Mask alignment').click()
    await panel.getByRole('button',{name:'Show or hide guides'}).click();await wait()
    await page.screenshot({path:output+'editor-skin.png'})
    await panel.getByRole('button',{name:'Show or hide guides'}).click();await wait()
  }
  await set(panel.getByLabel('Balance Blend'),0)
  assert.equal(before,await dots())
  await set(panel.getByLabel('Balance Blend'),50)
  const mid=await dots()
  assert.notEqual(mid,after);assert.notEqual(mid,before)
  await click('Cancel');await wait()
  assert.deepEqual(initial,await get())
  assert.equal(before,await dots())
  await click('Fit RF');await wait()
  assert.equal(mid,await dots())
  await click('Apply balance');await wait()
  const applied=await get()
  assert.notDeepEqual(initial.anatomy,applied.anatomy)
  for(const key of ['expression','precision','teeth','pins'])assert.deepEqual(initial[key],applied[key])
  assert.equal(mid,await dots())
  if(studio)await page.click('#undo')
  else await page.evaluate(()=>window.forma.travel(-1))
  await wait();assert.deepEqual(initial,await get())
  if(!studio){
    await click('Brows only')
    await panel.getByText('Mask alignment').click()
    await click('Show gaps');await wait()
    assert.equal(await page.locator('.brow-edge').count(),28)
    await click('Show gaps')
    await panel.getByText('Mask alignment').click()
    await click('Fit RF');await panel.getByLabel('Balance Blend').waitFor()
    await set(panel.getByLabel('Balance Blend'),100)
    await click('Apply balance');await wait()
    const brow=await get()
    assert.deepEqual(brow.values,initial.values)
    for(const side of ['left','right']){
      assert.ok(brow.anatomy[side].hairMidWidth)
      assert.ok(Object.keys(brow.anatomy[side]).every(k=>/^(hair|brow)/.test(k)))
    }
    await page.evaluate(()=>window.forma.travel(-1));await wait()
    assert.deepEqual(initial,await get())
    await click('All features')
    await panel.getByText('Mask alignment').click()
    await click('Show gaps');await wait()
    assert.ok(await page.locator('.balance-detail circle').count()>12)
    await set(panel.getByLabel('Mask Up'),2);assert.notEqual(frame,await mask())
    await click('Recenter');await wait();assert.equal(frame,await mask())
    await click('Off')
    await page.getByRole('button',{name:'Skeleton',exact:true}).first().click()
    const change=async(id,value)=>{
      const input=page.locator('[data-control="'+id+'"] input[type=range]').first()
      await input.scrollIntoViewIfNeeded()
      await input.press(value>0?'End':'Home')
      await wait()
      assert.equal((await get()).anatomy.left[id],value)
    }
    await change('boneBody',100)
    await page.screenshot({path:output+'skeleton.png'})
    for(const [region,id] of [['Tissue','buccalPad'],['Brows','hairTail']]){
      await page.getByRole('group',{name:'Shape region'}).getByRole('button',{name:region,exact:true}).click()
      await change(id,100)
      await page.screenshot({path:output+id+'.png'})
    }
    await change('hairInnerWidth',100)
    await change('hairMidWidth',100)
    await change('hairOuterWidth',-100)
    await page.getByRole('button',{name:'Tapered',exact:true}).click()
    await wait()
    await page.screenshot({path:output+'brow-sliders.png'})
    const edited=await get()
    await page.getByRole('button',{name:'Color, density and softness'}).click()
    await page.getByRole('button',{name:'Shape and thickness',exact:true}).click()
    await page.locator('[data-control="hairInnerWidth"]').first().waitFor()
    await page.reload()
    await page.waitForFunction(()=>window.forma?.model)
    assert.deepEqual((await get()).anatomy,edited.anatomy)
  }
 }
 assert.deepEqual(errors,[])
 console.log('RF controls and blend passed')
}finally{await browser.close()}
