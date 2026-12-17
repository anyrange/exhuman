import test from 'node:test'
import assert from 'node:assert/strict'
import {prepareLibrary} from '../../src/clothing/library-prepare.js'

// Manual animation frames keep click order independent of wall-clock time.
// An active motion preview leaves geometry to the live solver. A renderer
// already drawing offscreen can't accept speculative shader work.
function setup(t){
  const frames=[],applied=[]
  const ctx={s:{},tab:'Clothing',sub:'Library',motion:{active:true},runtime:{},
    stage:{renderer:{getRenderTarget:()=>({})}}}
  const original=globalThis.requestAnimationFrame
  globalThis.requestAnimationFrame=cb=>frames.push(cb)
  t.after(()=>{
    if(original)globalThis.requestAnimationFrame=original
    else delete globalThis.requestAnimationFrame
  })
  const library=prepareLibrary(ctx)
  t.after(library.clear)
  function card(id){
    const attrs=new Map()
    return library.connect({
      isConnected:true,querySelector:()=>({}),
      onclick:()=>applied.push(id),
      setAttribute:(key,value)=>attrs.set(key,value),
      removeAttribute:key=>attrs.delete(key),
      get busy(){return attrs.has('aria-busy')}
    },()=>({items:[]}))
  }
  return {ctx,library,card,applied,paint(){for(const fn of frames.splice(0))fn()}}
}

test('the last requested piece wins even when the first card is selected again',async t=>{
  const {card,paint,applied}=setup(t)
  const a=card('A'),b=card('B')
  const first=a.onclick(),next=b.onclick()
  assert.ok(b.busy&&!a.busy)
  const latest=a.onclick(),repeat=a.onclick()
  assert.ok(a.busy&&!b.busy)
  assert.deepEqual(applied,[])
  paint()
  await Promise.all([first,next,latest,repeat])
  assert.deepEqual(applied,['A'])
  assert.ok(!a.busy&&!b.busy)
})

test('a queued selection cannot edit another project, a detached card or an inactive library',async t=>{
  const {ctx,library,card,paint,applied}=setup(t)
  for(const cancel of [()=>ctx.s={},el=>el.isConnected=false,()=>ctx.sub='Outfit',library.clear]){
    ctx.sub='Library'
    const pick=card('A'),chosen=pick.onclick()
    cancel(pick)
    paint()
    await chosen
    assert.equal(pick.busy,false)
    assert.deepEqual(applied,[])
  }
})
