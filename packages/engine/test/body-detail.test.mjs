import test from 'node:test'
import assert from 'node:assert/strict'
import {packBodyDetail} from '../../setup/body-detail.mjs'
import {acquireBodyDetail} from '../src/skin/body-detail.ts'
import {stateFor} from '../src/app/runtime.ts'
import {normalizeProject} from '../src/app/storage.ts'

test('only new Petite projects start with subtle body texture',()=>{
  const s=stateFor('asian','epic')
  assert.equal(s.look.skinBodyDefinition,10)
  assert.equal(stateFor(undefined,'epic').look.skinBodyDefinition,10)
  assert.equal(stateFor('neutral','epic').look.skinBodyDefinition,100)
  for(const value of [0,10,100,148]){
    s.look.skinBodyDefinition=value
    assert.equal(normalizeProject(s).look.skinBodyDefinition,value)
  }
})

test('body normals and cavities decode independently with row wrap and one green flip',()=>{
  const packed=Buffer.alloc(48,255)
  packed.set([128,127,255, 130,120,251, 254,3,0, 1,255,2])
  packed.set([100,0,0, 0,255,0, 0,0,100, 0,1,100],12)
  assert.deepEqual([...packBodyDetail(packed,2)],[
    128,128,255,42, 130,135,251,0,
    126,125,255,57, 131,136,253,15
  ])
  assert.throws(()=>packBodyDetail(packed.subarray(1),2),/dimensions/)
})

test('comparison shares the body tile until the last material releases it',async t=>{
  const fetch=t.mock.method(globalThis,'fetch',async()=>new Response(new Uint8Array(2048*2048*4)))
  const [a,b]=await Promise.all([acquireBodyDetail(),acquireBodyDetail()])
  assert.equal(fetch.mock.callCount(),1)
  assert.equal(a.texture,b.texture)
  assert.equal(a.texture.generateMipmaps,true)
  let disposed=0
  a.texture.addEventListener('dispose',()=>disposed++)
  a.release();a.release()
  assert.equal(disposed,0)
  b.release()
  assert.equal(disposed,1)
})

test('only the latest texture choice publishes, even after a late response or disposal',async t=>{
  const {bodyTextureSlot}=await import('../src/skin/body-detail.ts')
  const finish=new Map()
  t.mock.method(globalThis,'fetch',async url=>new Promise(resolve=>{
    finish.set(Number(url.split('/').pop()),()=>resolve({ok:true,arrayBuffer:()=>new ArrayBuffer(2048*2048*4)}))
  }))
  const pending=acquireBodyDetail()
  finish.get(2)()
  const first=await pending,uniform={value:first.texture}
  const slot=bodyTextureSlot(first,uniform,()=>{})
  const old=slot.select(0),newer=slot.select(5)
  finish.get(5)()
  await newer
  const live=uniform.value
  assert.notEqual(live,first.texture)
  finish.get(0)()
  await old
  assert.equal(uniform.value,live)
  const last=slot.select(7)
  slot.dispose()
  finish.get(7)()
  await last
  assert.equal(uniform.value,live)
})
