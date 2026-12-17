// The headline agent task done the upstream way, in the style of scripts/qa/exports.mjs:
// launch Chrome, load the editor (?qa=1) from a running dev server, edit through
// window.forma, screenshot the canvas, and export the GLB through the UI's download path.
// Needs `vite --mode backend --port $PORT` running with the HUMANOIT_* asset roots.
// Lines ending in //timing are benchmark instrumentation, not part of the task.
import {chromium} from 'playwright-core'
import {mkdir} from 'node:fs/promises'
const out=process.env.OUT||'./output/qa/task'
await mkdir(out,{recursive:true})
const url='http://127.0.0.1:'+(process.env.PORT||5848)+'/editor.html?qa=1&preset=asian'
const t0=performance.now(),steps={},mark=name=>{steps[name]=Math.round(performance.now()-t0)} //timing
const browser=await chromium.launch({channel:'chrome',headless:true,args:(process.env.CHROME_ARGS||'').split(' ').filter(Boolean)})
mark('chrome') //timing
try{
  const page=await browser.newPage({viewport:{width:1440,height:900},deviceScaleFactor:1,acceptDownloads:true})
  page.setDefaultTimeout(180000)
  const errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  // The editor has no single "done" signal: wait out loading, pending edits and clothing bakes.
  const idle=()=>page.waitForFunction(()=>window.forma&&!forma.loading&&!forma.pending&&!forma.clothing?.baking&&document.documentElement.dataset.ready==='true',null,{polling:50})
  await page.goto(url)
  await idle()
  mark('ready') //timing
  // Height and waist: the Body → Params sliders write solver targets keyed by control id.
  await page.evaluate(()=>{
    const id=label=>forma.body.controls.find(c=>c.label===label).id
    forma.edit(s=>{s.targets[id('Height')]=170;s.targets[id('Waist')]=64},'commit',{measure:true})
  })
  await idle()
  // Hairstyle and colour: the Hair library replaces the state with the groom settings.
  await page.evaluate(async()=>{
    const {installedGrooms}=await import('/src/hair-studio/epic-grooms.js')
    const {settings}=await import('/src/hair-studio/curves.js')
    const groom=(await installedGrooms()).find(g=>g.cut==='Hair_S_Casual')
    const next=forma.snapshot()
    Object.assign(next.look,{hair:'studio',groom:{...structuredClone(settings(groom.cut)),title:groom.name,libraryId:groom.id,recentId:''},
      hairColor:'#3b2a20',showHair:true,head:'none',shade:'studio'})
    delete next.attachments.groom
    await forma.replace(next,{fit:false,keep:true,id:forma.saveId})
  })
  await idle()
  // Garment and dye: Clothing → Library card, then the region colour picker.
  await page.evaluate(async()=>{
    const {addGarmentPreset}=await import('/src/clothing/atelier.js')
    const {editRegion}=await import('/src/clothing/wardrobe.js')
    let id
    forma.edit(s=>{id=addGarmentPreset(s,'hoodie').id},'commit',{panel:true})
    forma.edit(s=>{editRegion(s.wardrobe.items.find(i=>i.id===id),'whole','material','color','#7a2e2e')},'commit',{panel:true})
  })
  await idle()
  mark('edits') //timing
  // Front view, then a screenshot of the viewport canvas.
  await page.evaluate(()=>{forma.focus('full',false);forma.view.orient('front',false)})
  await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))))
  await page.locator('.canvas-host canvas').screenshot({path:out+'/upstream.png'})
  mark('screenshot') //timing
  if(!process.env.LOOK_ONLY){ //timing
  // GLB through the Export dialog; accept the publisher-terms dialogs as they appear.
  await page.getByRole('button',{name:'Export',exact:true}).click()
  const pending=page.waitForEvent('download')
  await page.locator('.action-row').filter({has:page.getByText('Rigged model',{exact:true})}).click()
  const agree=page.locator('dialog.license-dialog[open] button[value=agree]')
  let download
  while(!download){
    download=await Promise.race([pending,agree.first().waitFor().then(()=>null,()=>null)])
    if(!download)await agree.first().click()
  }
  await download.saveAs(out+'/upstream.glb')
  mark('export') //timing
  } //timing
  if(errors.length)throw Error(errors.join('\n'))
}finally{
  await browser.close()
}
console.log(JSON.stringify({steps,total:Math.round(performance.now()-t0)})) //timing
