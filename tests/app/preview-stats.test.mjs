import test from 'node:test'
import assert from 'node:assert/strict'
import {watchPreview} from '../../src/studio/preview-stats.js'

function preview(t){
  let tick
  globalThis.document=new EventTarget()
  globalThis.requestAnimationFrame=fn=>{tick=fn;return 1}
  globalThis.cancelAnimationFrame=id=>{assert.equal(id,1);tick=null}
  t.after(()=>{
    delete globalThis.document
    delete globalThis.requestAnimationFrame
    delete globalThis.cancelAnimationFrame
  })
  const render={frame:0,calls:0,triangles:0}
  const info={autoReset:true,render,memory:{geometries:7,textures:9},programs:[{},{}],
    reset(){render.calls=render.triangles=0}}
  function pass(calls,triangles){
    if(info.autoReset)info.reset()
    render.frame++
    render.calls+=calls
    render.triangles+=triangles
  }
  const samples=[]
  const stop=watchPreview({info},stats=>samples.push(stats))
  return {tick:now=>tick(now),pass,samples,stop,info,render,scheduled:()=>tick}
}

test('preview diagnostics group passes, retain idle counts and ignore time in hidden tabs',t=>{
  const {tick,pass,samples,stop,info,render,scheduled}=preview(t)
  tick(0)
  pass(3,100)
  tick(100)
  pass(8,200)
  pass(1,1)
  tick(300)
  tick(500)
  // Two redraws 200 ms apart. The extra pass and the idle tail don't count.
  assert.deepEqual(samples[0],{fps:6,frame:500/3,peak:200,preview:5,calls:9,triangles:201,
    geometries:7,textures:9,programs:2})
  document.dispatchEvent(new Event('visibilitychange'))
  tick(10000)
  assert.equal(samples.length,1)
  tick(10500)
  assert.equal(samples[1].preview,0)
  assert.equal(samples[1].peak,500)
  assert.equal(samples[1].calls,9)
  stop()
  assert.equal(scheduled(),null)
  assert.equal(info.autoReset,true)
  pass(2,50)
  document.dispatchEvent(new Event('visibilitychange'))
  assert.equal(render.calls,2)
})

test('short pans keep their active rate across pauses and reporting boundaries',t=>{
  const {tick,pass,samples,stop}=preview(t)
  for(let frame=0;frame<=180;frame++){
    if(frame>=18&&frame<=24||frame>=55&&frame<=72)pass(8,100)
    tick(frame*1000/120)
  }
  assert.deepEqual(samples.map(s=>Math.round(s.preview)),[120,120,0])
  stop()
})

test('preview rate counts missed refreshes and real stalls during motion',t=>{
  const {tick,pass,samples,stop}=preview(t)
  for(let ms=0;ms<=500;ms+=10){
    if(ms%40===0)pass(8,100)
    tick(ms)
  }
  assert.equal(samples[0].fps,100)
  assert.equal(samples[0].preview,25)
  // No animation callback during the stall. It must remain in the sample.
  pass(8,100)
  tick(750)
  pass(8,100)
  tick(1000)
  assert.equal(samples[1].preview,2000/520)
  stop()
})

test('one-off redraws and tab switches do not invent a preview rate',t=>{
  const {tick,pass,samples,stop}=preview(t)
  tick(0)
  pass(8,100)
  tick(500)
  document.dispatchEvent(new Event('visibilitychange'))
  tick(10000)
  pass(8,100)
  tick(10500)
  assert.deepEqual(samples.map(s=>s.preview),[0,0])
  stop()
})
