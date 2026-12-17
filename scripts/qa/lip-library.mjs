// Exercise both collections in a fresh browser profile using a built-in rig.
import {chromium} from 'playwright-core'
import assert from 'node:assert/strict'
const base=new URL(process.env.HUMANOIT_URL||'http://127.0.0.1:5848/')
const browser=await chromium.launch({channel:'chrome',args:['--enable-unsafe-swiftshader']})
try{
  const page=await browser.newPage({viewport:{width:1440,height:990},serviceWorkers:'block'})
  const errors=[]
  page.setDefaultTimeout(30000)
  page.on('pageerror',e=>errors.push(e.message))
  page.on('console',m=>{if(/Shader Error|VALIDATE_STATUS|INVALID_|too many textures/i.test(m.text()))errors.push(m.text())})
  await page.route('**/*',route=>{
    const req=route.request()
    return new URL(req.url()).origin===base.origin&&req.method()==='GET'?route.continue():route.abort()
  })
  const button=name=>page.getByRole('button',{name,exact:true})
  const pick=name=>button('Use lip preset · '+name)
  const menu=async(name,item)=>{
    await button('Lip preset options · '+name).click()
    await page.getByRole('menuitem',{name:item,exact:true}).click()
  }
  const dialog=page.getByRole('dialog')
  const ready=async()=>{
    await page.waitForFunction(()=>window.forma?.model&&!forma.loading&&document.documentElement.dataset.ready==='true')
    await page.locator('.lip-library').waitFor()
  }
  const proof=async name=>{
    if(process.env.LIP_PROOF)await page.screenshot({path:process.env.LIP_PROOF+'/'+name+'.png'})
  }
  const url=new URL('editor.html?qa=1&motion=off&tab=Face&tool=Precision&precision=Lips&focus=mouth',base).href
  await page.goto(url)
  await ready()
  await page.evaluate(()=>{
    const s=forma.s
    s.head.anatomy={left:{sealWing:23,cheekPad:31},right:{bowNotch:12}}
    s.head.values={mouthWidth:20,noseWidth:5}
    s.head.expression={jawOpen:.2,blink:.03}
    s.look.lipScattering=65
    s.look.lipDefinition=13
  })
  // Create a synthetic personal preset in this isolated browser.
  await page.evaluate(async()=>{
    const {packLipMap}=await import('/src/lips/map.js')
    const {captureLipPreset}=await import('/src/lips/recipe.js')
    const {saveLipPreset}=await import('/src/app/storage.js')
    const sample=captureLipPreset(forma.s)
    sample.anatomy.left.lowerShelf=8
    sample.anatomy.right.lowerUndercut=9
    sample.anatomy.left.sealWing=sample.anatomy.right.bowNotch=0
    sample.expression.jawOpen=0
    Object.assign(sample.look,{lipMap:packLipMap(new Uint8Array(512*256*4).fill(128),'photo'),
      lipColor:'#bb7766',lipScattering:0,lipDefinition:0})
    await saveLipPreset({...sample,name:'Synthetic',id:crypto.randomUUID(),
      thumb:document.createElement('canvas').toDataURL('image/jpeg')})
    forma.panel(true)
  })
  await pick('Synthetic').click()
  await page.waitForFunction(()=>!!forma.s.look.lipMap)
  assert.deepEqual(await page.evaluate(()=>{
    const {look,head}=forma.s
    return [look.lipMap.length,look.lipColor,head.anatomy.left.lowerShelf,head.anatomy.right.lowerUndercut,
      head.values.noseWidth,head.anatomy.left.cheekPad,head.expression.blink,head.expression.jawOpen??0,
      look.lipScattering,look.lipDefinition,head.anatomy.left.sealWing??0,head.anatomy.right.bowNotch??0]
  }),[699063,'#bb7766',8,9,5,31,.03,0,0,0,0,0])
  await proof('selected')
  await page.keyboard.press('ControlOrMeta+z')
  await page.waitForFunction(()=>!forma.s.look.lipMap&&!forma.loading)
  assert.deepEqual(await page.evaluate(()=>[forma.s.look.lipScattering,forma.s.head.anatomy.left.sealWing]),[65,23])
  await page.keyboard.press('ControlOrMeta+Shift+z')
  await page.waitForFunction(()=>forma.s.look.lipMap&&!forma.loading)
  await page.locator('.lip-library').getByRole('button',{name:'Save preset'}).click()
  await dialog.getByLabel('Lip preset name').fill('My sample')
  await dialog.getByRole('button',{name:'Save preset'}).click()
  await pick('My sample').waitFor()
  await menu('My sample','Rename lip preset')
  await dialog.getByLabel('Lip preset name').fill('Saved sample')
  await dialog.getByRole('button',{name:'Rename'}).click()
  await pick('Saved sample').waitFor()
  assert.equal(await pick('Saved sample').getAttribute('aria-pressed'),'true')
  assert.equal(await pick('Synthetic').getAttribute('aria-pressed'),'false')
  await proof('saved')
  await page.goto(url)
  await ready()
  await pick('Saved sample').waitFor()
  await menu('Saved sample','Copy to this project')
  await page.waitForFunction(()=>forma.s.lipLibrary?.length===1)
  await page.locator('.lip-library').getByRole('button',{name:'This project'}).click()
  await pick('Saved sample').waitFor()
  assert.ok(await page.evaluate(async()=>{
    const {bundle,readProject}=await import('/src/app/storage.js')
    const state=await readProject(await bundle(forma.s))
    return state.lipLibrary[0].look.lipMap===forma.s.lipLibrary[0].look.lipMap
  }))
  await page.evaluate(()=>{forma.s.head.expression={jawOpen:.2};delete forma.s.look.lipMap})
  await page.locator('.lip-library').getByText('Include mouth pose').click()
  await pick('Saved sample').click()
  assert.deepEqual(await page.evaluate(()=>[forma.s.look.lipMap?.length,forma.s.head.expression.jawOpen]),[699063,.2])
  page.on('dialog',d=>d.accept())
  await menu('Saved sample','Remove lip preset')
  await pick('Saved sample').waitFor({state:'hidden'})
  assert.equal(await page.evaluate(()=>forma.s.look.lipMap.length),699063)
  await page.keyboard.press('ControlOrMeta+z')
  await pick('Saved sample').waitFor()
  await page.locator('.lip-library').getByRole('button',{name:'My library'}).click()
  await menu('Saved sample','Remove lip preset')
  await pick('Saved sample').waitFor({state:'hidden'})
  assert.equal(await page.evaluate(()=>forma.s.lipLibrary.length),1)
  assert.deepEqual(errors,[])
  console.log('Lip library passed. Applied a synthetic preset, restored undo/redo, saved, renamed, reloaded, copied to project, archived, preserved pose and removed independent copies.')
}finally{await browser.close()}
