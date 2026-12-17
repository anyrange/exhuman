import test from 'node:test'
import assert from 'node:assert/strict'
import {N,stride} from '../../src/hair-studio/curves.js'
import {buildLocks} from '../../src/hair-studio/locks/build.js'
import {bakeStorage,expiredLocks,saveLocks} from '../../src/hair-studio/locks/cache.js'
import {lockKey,prepareLocks} from '../../src/hair-studio/locks/prepare.js'
import {validBindings} from '../../src/hair-studio/locks/view-bins.js'

function fixture(n=64){
  const out=new Float32Array(stride*n)
  for(let i=0;i<n;i++)for(let j=0;j<N;j++){
    const t=j/(N-1)
    out.set([.03+.0001*i,1.69-.21*t,.08+.008*Math.cos(t*8+i*.04)],i*stride+3*j)
  }
  const keys=Uint32Array.from({length:n},(_,i)=>i+100)
  return {out,keys,ids:Uint16Array.from(keys,k=>k%2),cut:'custom',holds:Float32Array.of(.1,.7),
    zones:Uint8Array.of(0,1),sourceLocks:Int32Array.from(keys,k=>k%3),inner:new Uint8Array(n)}
}

test('the lock digest covers generator code and the exact fitted arrays, ignoring material and unrelated memory',async()=>{
  const input=fixture(),digest=await lockKey(input,'A')
  assert.match(digest,/^[a-f0-9]{64}$/)
  assert.notEqual(await lockKey(input,'B'),digest)
  assert.notEqual(await lockKey({...input,cut:'braid'},'A'),digest)
  assert.notEqual(await lockKey({...input,inner:null},'A'),digest)
  assert.notEqual(await lockKey({...input,wisps:new Uint8Array(input.ids.length)},'A'),digest)
  assert.equal(await lockKey({...input,support:new Uint8Array(5)},'A'),digest)
  assert.equal(await lockKey({...input,pigment:'#FFE490'},'A'),digest)
  for(const [name,view] of Object.entries(input)){
    if(!ArrayBuffer.isView(view))continue
    const padded=new view.constructor(view.length+2).fill(12)
    padded.set(view,1)
    const sub=padded.subarray(1,-1)
    assert.equal(await lockKey({...input,[name]:sub},'A'),digest,name)
    new Uint8Array(sub.buffer,sub.byteOffset,sub.byteLength)[sub.byteLength-1]^=1
    assert.notEqual(await lockKey({...input,[name]:sub},'A'),digest,name)
  }
})

test('pure assembly binds every fitted fiber to its lock and transfers shared arrays exactly once',()=>{
  const input=fixture(),before=structuredClone(input),progress=[]
  const bake=buildLocks(input,f=>progress.push(f))
  assert.deepEqual(input,before)
  assert.ok(progress.length>0&&progress.every((f,i)=>f>(progress[i-1]??0)&&f<=1))
  const {clusters,rig,cards,optics,fiberLocks}=bake
  assert.equal(rig.parent,clusters.parent)
  assert.equal(rig.parentRepresentatives,clusters.parentRepresentatives)
  assert.equal(rig.parentCount,clusters.parentCount)
  assert.equal(rig.frames.centers.length,clusters.groups.length*stride)
  assert.equal(optics.visibility.length,clusters.groups.length*N*4)
  assert.ok(validBindings(bake.bindings,input.ids.length))
  assert.equal(validBindings({...bake.bindings,path:new Float32Array(4)},input.ids.length),false)
  assert.equal(validBindings(null,input.ids.length),false)
  assert.ok(cards.atlas.coverage.length&&cards.positions.length)
  assert.ok(fiberLocks instanceof Uint16Array)
  assert.equal(fiberLocks.length,input.ids.length)
  for(const [lock,group] of clusters.groups.entries())for(const i of group)assert.equal(fiberLocks[i],lock)
  const {bytes,buffers}=bakeStorage(bake)
  assert.ok(bytes>=buffers.reduce((sum,b)=>sum+b.byteLength,0))
  const copy=structuredClone(bake,{transfer:buffers})
  assert.equal(copy.rig.parent,copy.clusters.parent)
  assert.equal(copy.fiberLocks.length,input.ids.length)
  assert.deepEqual(input,before)
  assert.throws(()=>buildLocks(fixture(0)),/empty/)
})

test('lock cache enforces both LRU budgets and replacement does not count twice',async()=>{
  const MiB=1024*1024
  const rows=Array.from({length:15},(_,i)=>({key:i,time:15-i,bytes:MiB}))
  assert.deepEqual(expiredLocks(rows.slice().reverse(),16,MiB),[11,12,13,14])
  assert.deepEqual(expiredLocks(rows.slice(),0,MiB),[12,13,14])
  assert.deepEqual(expiredLocks(rows.slice(0,4),0,126*MiB),[3])
  await assert.rejects(saveLocks('huge',{},129*MiB),/budget/)
})

test('the worker still returns a complete bake when IndexedDB refuses quota',async t=>{
  for(const key of ['self','indexedDB']){
    const descriptor=Object.getOwnPropertyDescriptor(globalThis,key)
    t.after(()=>{
      if(descriptor)Object.defineProperty(globalThis,key,descriptor)
      else delete globalThis[key]
    })
  }
  globalThis.indexedDB={open(){throw new DOMException('','QuotaExceededError')}}
  const messages=[]
  globalThis.self={postMessage:(data,transfer)=>messages.push(structuredClone(data,{transfer}))}
  await import('../../src/hair-studio/locks/worker.js')
  const input=fixture()
  await self.onmessage({data:{key:'example',input}})
  const {bake}=messages.pop()
  assert.ok(messages.every(m=>m.progress>0&&m.progress<1))
  assert.equal(bake.storageError,'QuotaExceededError')
  assert.equal(bake.key,'example')
  assert.equal(bake.cached,false)
  assert.equal(bake.fiberLocks.length,input.ids.length)
  assert.ok(bake.cards.atlas.coverage.byteLength)
})

// Emulate the browser's transfer boundary. Tests control message delivery so
// stale, canceled and shared requests exercise the actual client lifecycle.
function workers(t){
  const all=[]
  const prior=Object.getOwnPropertyDescriptor(globalThis,'Worker')
  t.after(()=>{
    if(prior)Object.defineProperty(globalThis,'Worker',prior)
    else delete globalThis.Worker
    for(const worker of all)assert.equal(worker.terminations,1)
  })
  globalThis.Worker=class{
    terminations=0
    constructor(){all.push(this)}
    postMessage(value,transfer){this.payload=structuredClone(value,{transfer})}
    respond(){this.onmessage({data:{bake:{key:this.payload.key,fiberLocks:Uint16Array.of(3)}}})}
    terminate(){this.terminations++}
  }
  return all
}

function request(input,options={}){
  let ready
  const started=new Promise(resolve=>{ready=resolve})
  const done=prepareLocks(input,{...options,onProgress:f=>{
    if(f>0)ready()
    options.onProgress?.(f)
  }})
  return {started,done}
}

test('matching consumers share a worker, snapshot inputs and own separate results',async t=>{
  const all=workers(t)
  const source=fixture(),copy=structuredClone(source),progress=[]
  const a=request(source,{onProgress:f=>progress.push(f)})
  source.out[2]=9
  const b=request(copy)
  await Promise.all([a.started,b.started])
  assert.equal(all.length,1)
  assert.deepEqual(all[0].payload.input,copy)
  assert.equal(source.out[2],9)
  all[0].onmessage({data:{progress:.5}})
  all[0].respond()
  const [first,second]=await Promise.all([a.done,b.done])
  first.fiberLocks[0]=77
  assert.equal(second.fiberLocks[0],3)
  assert.equal(first.key,await lockKey(copy,'node'))
  assert.equal(progress[0],0)
  assert.deepEqual(progress.slice(-2),[.5,1])
})

test('canceling one client keeps others alive and canceling the last terminates the worker',async t=>{
  const all=workers(t),source=fixture()
  await assert.rejects(prepareLocks(source,{signal:AbortSignal.abort()}),{name:'AbortError'})
  assert.equal(all.length,0)
  const first=new AbortController(),second=new AbortController()
  const a=request(source,{signal:first.signal}),b=request(source,{signal:second.signal})
  await Promise.all([a.started,b.started])
  first.abort()
  await assert.rejects(a.done,{name:'AbortError'})
  assert.equal(all[0].terminations,0)
  second.abort()
  await assert.rejects(b.done,{name:'AbortError'})
  assert.equal(all[0].terminations,1)
  const retry=request(source)
  await retry.started
  all[1].respond()
  await retry.done
})

test('a forced rebuild supersedes a pending cache lookup without orphaning either job',async t=>{
  const all=workers(t),source=fixture()
  const lookup=request(source)
  await lookup.started
  const forced=request(source,{rebuild:true})
  await forced.started
  assert.equal(all[1].payload.rebuild,true)
  all[0].respond()
  await lookup.done
  const latest=request(source)
  await latest.started
  assert.equal(all.length,2)
  all[1].respond()
  await Promise.all([latest.done,forced.done])
})

test('bad worker data, browser failures and throwing callbacks do not poison future jobs',async t=>{
  const all=workers(t),source=fixture()
  for(const send of [
    w=>w.onmessage({data:null}),
    w=>w.onmessage({data:{bake:{key:'unrelated'}}}),
    w=>w.onmessage({data:{error:'invalid bake'}}),
    w=>w.onerror({message:'worker failed'}),
    w=>w.onmessageerror(),
  ]){
    const job=request(source)
    await job.started
    send(all.at(-1))
    await assert.rejects(job.done)
  }
  await assert.rejects(prepareLocks(source,{onProgress:f=>{if(f>0)throw Error('disposed')}}),/disposed/)
  const retry=request(source)
  await retry.started
  all.at(-1).respond()
  await retry.done
})
