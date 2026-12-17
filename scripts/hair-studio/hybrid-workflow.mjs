// Run in an isolated browser against a local Humanoit Vite server. Never connect
// to an existing profile. Set HAIR_FILE to exercise a private .hair archive.
import {chromium} from 'playwright-core'
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {strict as assert} from 'node:assert'
import {unzipSync,strFromU8} from 'fflate'
import {legacyCut} from './legacy.mjs'

const origin=process.env.ORIGIN||'http://127.0.0.1:5906'
const fixture=process.env.HAIR_FILE
const out=resolve(process.env.OUT||'output/playwright/hair-full/workflow')
mkdirSync(out,{recursive:true})
const browser=await chromium.launch({headless:true,channel:'chrome'})
const page=await browser.newPage({viewport:{width:1440,height:970},reducedMotion:'reduce',deviceScaleFactor:1})
const report={errors:[],files:[],checks:[]}
page.setDefaultTimeout(60000)
const problem=msg=>{report.errors.push(msg);console.error(msg)}
page.on('pageerror',e=>problem(e.stack||e.message))
page.on('console',m=>{if(m.type()==='error'||/GL_INVALID|WebGL context lost|GL_OUT_OF_MEMORY/i.test(m.text()))problem(m.text())})
await page.route('**/*',route=>{
  const url=new URL(route.request().url())
  if(url.origin!==origin)return route.abort()
  if(fixture&&url.pathname==='/fixture.hair')return route.fulfill({path:resolve(fixture),contentType:'application/octet-stream'})
  return route.continue()
})
const panel=page.locator('.groom-studio')
const click=name=>panel.getByRole('button',{name,exact:true}).first().click()
const state=()=>page.evaluate(()=>{
  const f=window.forma,st=f.stage.figure.studio,{locks,hybrid}=st,s=f.s.look.groom
  return {mode:st.mode,setting:s.renderMode,phase:st.lockStatus.phase,cached:locks?.cached,key:locks?.key,
    width:s.width,coverage:s.coverage??100,hybrid:!!hybrid?.mesh.visible,strands:st.view.mesh.visible,
    suspended:st.view.suspended,guides:st.view.guides.visible,shape:!!st.source?.visible,stats:hybrid?.stats,paused:!st.simulation}
})
async function log(msg){
  const result=await state()
  report.checks.push({msg,...result})
  console.log(msg,result.mode,result.phase,result.key?.slice(0,12))
  return result
}
const snap=async k=>page.screenshot({path:out+'/'+k+'.png'})
const wait=async()=>page.waitForFunction(()=>forma.stage.figure.studio.lockStatus.phase==='ready')
async function download(name,filename){
  const [d]=await Promise.all([page.waitForEvent('download',{timeout:120000}),click(name)])
  assert.equal(await d.failure(),null)
  await d.saveAs(out+'/'+filename)
  const bytes=readFileSync(out+'/'+filename)
  report.files.push({name,filename,bytes:bytes.length})
  console.log('downloaded',d.suggestedFilename(),bytes.length)
  return bytes
}
function glb(bytes){
  const v=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength)
  assert.equal(v.getUint32(0,true),0x46546c67)
  assert.equal(v.getUint32(8,true),bytes.length)
  const meta=JSON.parse(strFromU8(bytes.subarray(20,20+v.getUint32(12,true))))
  for(const mesh of meta.meshes)for(const p of mesh.primitives){
    const bound=meta.accessors[p.attributes.POSITION]
    assert.ok(bound.max.every(Number.isFinite)&&bound.min.every(Number.isFinite))
  }
  return meta
}
try{
  await page.goto(origin+'/editor.html?qa&tab=Style&tool=Hair&focus=head&preset=asian')
  await page.waitForFunction(()=>window.forma?.stage?.model&&!forma.loading&&document.documentElement.dataset.ready==='true')
  if(fixture)await page.evaluate(async()=>{
    const {readHairFile,applyStyle}=await import('/src/hair-studio/library.js')
    const entry=await readHairFile(new File([await (await fetch('/fixture.hair')).blob()],'Example.hair'))
    await applyStyle(forma,entry)
    forma.focus('head',false)
  })
  else await legacyCut(page,'Waves')
  await click('Edit hairstyle')
  await wait()
  const a=await log('initial')
  assert.equal(a.mode,'Hybrid')
  assert(a.hybrid&&!a.strands&&a.suspended&&a.stats.locks>0)
  await snap('01-editor')
  await click('Locks')
  assert.equal((await log('debug')).mode,'Locks')
  await snap('02-locks')
  await click('Motion')
  assert.equal((await log('leave lock inspection')).mode,'Hybrid')
  await click('Edit')
  if(fixture){
    await click('Shape')
    assert.equal((await state()).shape,true)
    await click('Bake')
    assert.equal((await log('leave shape')).mode,'Hybrid')
    await click('Edit')
  }
  await click('Guides')
  assert.equal((await log('guides')).guides,true)
  await click('Strands')
  const b=await log('reference')
  assert.equal(b.setting,'strands')
  assert(b.strands&&!b.hybrid&&!b.suspended)
  await click('Hybrid')
  assert.equal((await log('returned')).key,a.key)
  await click('Scissors')
  assert.equal((await state()).mode,'Strands')
  await click('Motion')
  assert.equal((await log('leave scissors')).mode,'Hybrid')
  await click('Edit')
  await click('Scissors')
  await click('Pan')
  assert.equal((await state()).mode,'Hybrid')
  const coverage=panel.getByLabel('Coverage value',{exact:true})
  if(!(await coverage.isVisible()))await panel.getByText('Fiber detail',{exact:true}).first().click()
  await coverage.fill('123')
  await coverage.press('Enter')
  const c=await log('coverage')
  assert.equal(c.coverage,123)
  assert.equal(c.key,a.key)
  assert.equal(c.width,a.width)
  await page.evaluate(()=>{
    const f=window.forma,st=f.stage.figure.studio
    window.beforeFit=st.view
    f.edit(s=>s.look.groom.edits.push({op:'Tint',hits:[[0,.9]],delta:[0,0,0],t:.25}),'commit')
  })
  assert(await page.evaluate(()=>window.beforeFit===forma.stage.figure.studio.view))
  assert.equal((await log('live tint')).key,a.key)
  await click('Motion')
  await click('Shake test')
  await page.waitForFunction(()=>forma.stage.figure.studio.simulation?.stats?.steps>4)
  report.shake=await page.evaluate(()=>{
    const st=forma.stage.figure.studio
    const d=st.simulation.delta
    return {stats:st.simulation.stats,moved:d.some(x=>Math.abs(x)>.0002),finite:d.every(Number.isFinite)}
  })
  assert(report.shake.moved&&report.shake.finite)
  await click('Rest')
  assert(await page.evaluate(()=>!forma.stage.figure.studio.simulation))
  await click('Bake')
  await snap('03-bake')
  await click('Rebuild locks')
  await wait()
  const d=await log('forced rebuild')
  assert.equal(d.key,a.key)
  assert.equal(d.cached,false)
  const style=unzipSync(await download('Save editable style','style.hair'))
  const data=JSON.parse(strFromU8(style['style.json']))
  assert.equal(data.groom.coverage,123)
  assert(data.groom.edits.some(e=>e.op==='Tint'))
  const game=unzipSync(await download('Game pack · ZIP','game.zip'))
  const manifest=report.game=JSON.parse(strFromU8(game['manifest.json']))
  assert.equal(manifest.motion.frames,90)
  assert.equal(manifest.motion.sample,true)
  assert.deepEqual(manifest.levels.map(x=>x.id),['near','mid','crowd'])
  for(const l of manifest.levels){
    const meta=glb(game[l.file])
    assert(l.vertices<=l.budget)
    assert.equal(!!meta.animations?.length,l.id!=='crowd')
  }
  const runtime=unzipSync(await download('Runtime data','runtime.zip'))
  assert(runtime['locks/manifest.json']&&runtime['fibers.f32']&&runtime['rest.f32'])
  assert.equal(runtime['fibers.f32'].length,data.groom.density*24*3*4)
  const staticFile=glb(await download('Hair cards · GLB','cards.glb'))
  assert(staticFile.images.length>0)
  assert(staticFile.meshes.length&&staticFile.accessors[staticFile.meshes[0].primitives[0].attributes.POSITION].count>0)
  await page.evaluate(async()=>{
    const f=window.forma,st=f.stage.figure.studio
    const {withBakedHair}=await import('/src/hair-studio/bake.js')
    try{await withBakedHair(f,async()=>{
      const card=st.root.parent.children.find(o=>o.name==='Baked hair cards')
      if(!card||st.root.visible||!card.material.map)throw Error('Missing fitted static mesh')
      throw Error('Interrupted character export')
    })}catch(error){if(error.message!=='Interrupted character export')throw error}
    if(!st.root.visible||st.root.parent.children.some(o=>o.name==='Baked hair cards'))throw Error('Character export left the groom hidden')
    f.edit(s=>s.look.groom.length-=5,'commit')
    await st.ensureLocks()
  })
  assert.notEqual((await log('length changed')).key,a.key)
  await page.evaluate(async()=>{
    const f=window.forma,st=f.stage.figure.studio
    f.edit(s=>s.look.groom.length+=5,'commit')
    await st.ensureLocks()
  })
  const restored=await log('reuse')
  assert.equal(restored.key,a.key)
  assert(restored.cached)
  assert.equal(report.errors.length,0)
  report.passed=true
}finally{
  if(!report.passed)await snap('failed').catch(()=>{})
  writeFileSync(out+'/report.json',JSON.stringify(report,null,2))
  await browser.close()
}
