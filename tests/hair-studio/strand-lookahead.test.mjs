import test from 'node:test'
import assert from 'node:assert/strict'
import {Vector3} from 'three'
import {N} from '../../src/hair-studio/curves.js'
import {initialSpans,previewOrder} from '../../src/hair-studio/strand-preview-order.js'
import {strandLookahead} from '../../src/hair-studio/strand-lookahead.js'

test('prefetched depth order matches live sorting and rejects stale poses, views and plans',async t=>{
  const previous={Worker:globalThis.Worker,self:globalThis.self}
  t.after(()=>{
    for(const [k,v] of Object.entries(previous))if(v===undefined)delete globalThis[k];else globalThis[k]=v
  })
  let client,pending,closed
  globalThis.self={postMessage(data,transfer){client.onmessage({data:structuredClone(data,{transfer})})}}
  await import('../../src/hair-studio/strand-order-worker.js')
  globalThis.Worker=class{
    constructor(){client=this}
    postMessage(data,transfer){pending=structuredClone(data,{transfer})}
    terminate(){closed=true}
  }
  const ids=Uint16Array.of(0,1),out=new Float32Array(N*6)
  const fibers={ids,out,inner:Uint8Array.of(0,1)}
  const motion=Float32Array.from({length:8*N},(_,i)=>.01*Math.cos(i))
  const plan=initialSpans(fibers),axis=new Vector3(0,0,1)
  const ahead=strandLookahead(fibers,2*N),order=previewOrder(fibers,2*N)
  order.transition.advance(plan,0,0)
  let old
  for(const slots of [new Uint32Array(N*2).fill(1),null,new Uint32Array()]){
    const contact=slots?.length===0?null:new Uint8Array(8*N).fill(137)
    const key=ahead.request(plan,axis,{motion,contact},slots)
    assert.ok(key)
    assert.equal(ahead.request(plan,axis,{motion},slots),undefined)
    assert.equal(ahead.consume(key,order,axis),null)
    if(old){
      assert.ok(pending.words.byteLength)
      assert.equal(pending.plan,undefined)
      assert.equal(pending.fibers,undefined)
    }
    self.onmessage({data:pending})
    assert.equal(ahead.consume(old,order,axis),null)
    assert.equal(ahead.consume(key,order,new Vector3(1,0,0)),null)
    const size=order.sort(axis,motion,contact,slots)
    const expected=order.texture.image.data.slice(0,2*size)
    order.texture.image.data.fill(0)
    assert.equal(ahead.consume(key,order,axis),size)
    assert.deepEqual(order.texture.image.data.slice(0,2*size),expected)
    assert.equal(motion.length,8*N)
    old=key
  }
  order.transition.advance(initialSpans(fibers),100,125)
  assert.equal(ahead.consume(old,order,axis),null)
  order.transition.advance(order.transition.target,230,125)
  assert.equal(ahead.consume(old,order,axis),null)
  ahead.dispose()
  assert.equal(closed,true)
  assert.equal(ahead.consume(old,order,axis),null)
  order.dispose()
})
