// Exercise the measurement bounds and both reset actions from
// the visible controls. Compare all 54,412 rest points after each undo.
import {chromium} from 'playwright-core'
import {mkdir,writeFile} from 'node:fs/promises'
import assert from 'node:assert/strict'
const port=process.env.PORT||5848,dir='output/qa/head-evaluation-'+port+'/',root='http://127.0.0.1:'+port+'/'
await mkdir(dir,{recursive:true})
const browser=await chromium.launch({channel:'chrome'})
const report={port,errors:[],tests:[]}
const page=await browser.newPage({viewport:{width:1570,height:1010},reducedMotion:'reduce'})
page.setDefaultTimeout(15000)
page.on('pageerror',e=>{report.errors.push(e.message);console.warn('PAGE',e.message)})
page.on('console',m=>{if(m.type()==='error')report.errors.push(m.text().slice(0,160))})
const ready=()=>page.waitForFunction(()=>window.forma&&!forma.loading&&document.documentElement.dataset.ready==='true',null,{timeout:45000})
const role=(role,name)=>page.getByRole(role,{name,exact:true})
const click=async name=>{await role('button',name).click();await ready()}
const measure=async label=>{
  const values=await page.evaluate(async()=>{
    const {model:m,s}=forma,h=s.head
    const hash=async a=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',a))).map(x=>x.toString(16).padStart(2,'0')).join('')
    const pos=m.restPositions
    if(!pos.every(Number.isFinite)||!m.head.eyeLeft.every(Number.isFinite))throw Error('Invalid position')
    return {name:h.preset,global:h.detailScale,scale:h.scale,body:await hash(pos.slice(24049*3)),raw:await hash(m.raw),
      anchor:await hash(m.head.anchor),mesh:await hash(pos),joints:await hash(m.restJoints),coupled:m.head.coupled,
      neck:(h.appliedBlends||[]).filter(x=>x.resetNeck).length,gl:forma.stage.renderer.getContext().getError(),undo:forma.undo.length}
  })
  assert.equal(values.gl,0);report.tests.push({label,...values})
  console.log(label,values.name,values.scale,values.global,values.neck,values.mesh.slice(-8))
  return values
}
const edit=async(label,value)=>{
  const field=role('spinbutton',label+' value')
  await field.fill(String(value));await field.press('Enter');await ready()
}
const eq=(a,b,keys=['mesh','joints','body','anchor','raw','name','scale','global','neck'])=>{
  for(const key of keys)assert.deepEqual(a[key],b[key],key)
}
try{
  await page.goto(root+'?qa=1&preset=ue:Ada&tab=Face&tool=Shape&focus=head&motion=off')
  await ready()
  const initial=await measure('start')
  assert(initial.coupled)
  for(const [label,min,max] of [['Global delta',0,1],['Head scale',.8,1.3]]){
    const field=role('spinbutton',label+' value')
    assert.equal(+await field.getAttribute('min'),min)
    assert.equal(+await field.getAttribute('max'),max)
    for(const v of [min,max]){
      if(v===1)continue
      await edit(label,v)
      const edited=await measure(label+' '+v)
      eq(initial,edited,['body','raw','joints']);assert.notEqual(initial.mesh,edited.mesh)
      assert.equal(edited[label==='Global delta'?'global':'scale'],v)
      await click('Undo (⌘Z)');eq(await measure('undo '+v),initial)
    }
  }
  await edit('Global delta',.6);await edit('Head scale',1.07)
  const scaled=await measure('scaled')
  await click('Align neck to body')
  const neck=await measure('aligned')
  eq(neck,scaled,['body','joints','scale','global','raw','name'])
  assert.equal(neck.neck,1);assert.notEqual(neck.mesh,scaled.mesh)
  await click('Undo (⌘Z)');eq(await measure('undo neck'),scaled)
  await click('Redo (⇧⌘Z)');eq(await measure('redo neck'),neck)
  await role('button','Align neck to body').locator('xpath=ancestor::details[1]').screenshot({path:dir+'parameters.png'})
  await click('Reset head parameters')
  const reset=await measure('reset')
  assert.equal(reset.name,'neutral');assert.equal(reset.neck,0)
  eq(neck,reset,['body','joints','scale','global','raw']);assert.notEqual(neck.mesh,reset.mesh)
  await click('Undo (⌘Z)');eq(await measure('undo default'),neck)
  await click('Save project (⌘S)')
  await page.goto(root+'?qa=1&tab=Face&tool=Sculpt&motion=off');await ready()
  eq(await measure('reopened'),neck)
  for(const tool of ['Sculpt','Transform','Blend']){
    if(tool!=='Sculpt')await click(tool)
    const section=page.locator('details').filter({has:page.locator('summary .section-title',{hasText:/^Head parameters$/})})
    if(!await section.evaluate(x=>x.open))await section.locator('summary').click()
    await role('button','Align neck to body').waitFor()
    assert.equal(+await role('spinbutton','Head scale value').inputValue(),1.07)
    assert.equal(+await role('spinbutton','Global delta value').inputValue(),.6)
  }
  await click('Remove face edit 1');eq(await measure('removed neck'),scaled)
  assert.deepEqual(report.errors,[])
}finally{await writeFile(dir+'report.json',JSON.stringify(report,null,2));await browser.close()}
