// Count work on the editor's actual range inputs, independently of GPU speed.
// A synthetic smoothing layer exercises the expensive identity path without a
// downloaded face or any change to a user's browser library.
import assert from 'node:assert/strict'
import {chromium} from 'playwright-core'

const browser=await chromium.launch({channel:'chrome'})
try{
  const page=await browser.newPage({viewport:{width:1440,height:900},reducedMotion:'reduce'})
  const errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  page.on('console',m=>{if(m.type()==='error')errors.push(m.text())})
  const url=new URL('?qa=1&preset=asian&tab=Body&tool=Params&motion=off',process.env.HUMANOIT_URL||'http://127.0.0.1:5848/editor')
  await page.goto(url.href)
  await page.waitForFunction(()=>window.humanoit&&!humanoit.loading)
  const result=await page.evaluate(()=>{
    const ctx=window.humanoit
    ctx.edit(s=>{s.head.smoothing={cheeks:84,chin:55}})
    const outfit=ctx.clothing.instances()
    let fits=0
    for(const {instance} of outfit){
      const update=instance.update
      instance.update=function(...args){fits++;return update.apply(this,args)}
    }
    const controls=[
      ['Face','Neck length'],['Face','Neck width'],['Face','Head scale'],
      ['Eyes','Globe spacing'],['Hands','Hand size'],['Feet','Selected toe outline']
    ]
    for(const [tab,label] of controls){
      if(ctx.tab!==tab)ctx.switchTab(tab,false,'Shape')
      const track=[...document.querySelectorAll('.fields .track')].find(t=>t.ariaLabel===label)
      if(!track)throw Error('Missing '+label)
      const before=fits,history=ctx.undo.length,anchor=ctx.model.head.anchor
      const initial=ctx.model.positions.slice()
      for(const fraction of [.24,.65,.78]){
        track.value=+track.min+fraction*(track.max-track.min)
        track.dispatchEvent(new Event('input',{bubbles:true}))
        if(!ctx.bodyPreview||fits!==before)throw Error('Full garment fit on '+label)
        if(label.startsWith('Neck')&&ctx.model.head.anchor!==anchor)throw Error('Refitted local face on '+label)
      }
      if(initial.every((v,i)=>ctx.model.positions[i]===v))throw Error('No live deformation on '+label)
      track.dispatchEvent(new Event('change',{bubbles:true}))
      if(ctx.bodyPreview||ctx.pending||ctx.undo.length!==history+1||fits===before)throw Error('Incomplete commit on '+label)
      // Evict the single-identity cache and compare with an independent
      // settled solve. Preview offsets must never become the saved result.
      const displayed=ctx.model.positions.slice()
      ctx.fitIdentity(false,ctx.undo.at(-1).s)
      const final=ctx.fitIdentity()
      if(!displayed.every((v,i)=>Math.abs(final.positions[i]-v)<1e-6))throw Error('Release mismatch on '+label)
    }
    return {garments:outfit.length,controls:controls.length,fits}
  })
  assert.equal(result.garments,2)
  assert.equal(result.fits,result.controls*result.garments)
  assert.deepEqual(errors,[])
  console.log('Dressed face and extremity drags',result)
}finally{await browser.close()}
