import {test} from 'node:test'
import assert from 'node:assert/strict'
import {previewJobs} from '../../src/motion/preview-jobs.ts'

function setup(options){
  const workers=[],captures=[]
  const jobs=previewJobs(()=>{
    const worker={
      sent:[],terminated:false,
      postMessage(input){this.sent.push(structuredClone(input))},
      terminate(){this.terminated=true},
      send(data){this.onmessage({data})}
    }
    workers.push(worker)
    return worker
  },options)
  function open(key,input={key},rebuild=false){
    const messages=[],errors=[]
    const client=jobs.acquire(key,()=>{
      captures.push(key)
      return {input,face:'original'}
    },rebuild)
    client.onmessage=({data})=>messages.push(data)
    client.onerror=error=>errors.push(error.message)
    return {client,messages,errors}
  }
  return {open,workers,captures}
}

test('a warm Body loop can play while a take finishes and the detached take can be reused',async()=>{
  const {open,workers,captures}=setup()
  const first=open('body')
  workers[0].send({ready:true,count:150})
  first.client.face='edited'
  first.client.release()
  const clip=open('take')
  workers[1].send({progress:25})
  clip.client.release()
  const body=open('body')
  await Promise.resolve()
  assert.equal(body.client.face,'edited')
  body.client.postMessage({index:3})
  assert.deepEqual(workers[0].sent.at(-1),{index:3})
  workers[1].send({progress:90})
  workers[1].send({ready:true,count:301})
  assert.deepEqual(clip.messages,[{progress:25}])
  assert.deepEqual(body.messages,[{ready:true,restored:true,count:150}])
  body.client.release()
  const again=open('take')
  await Promise.resolve()
  assert.equal(again.messages[0].count,301)
  assert.deepEqual(captures,['body','take'])
  assert.ok(workers.every(w=>!w.terminated))
})

test('rejoining a pending job replays progress and only an explicit cancellation kills it',async()=>{
  const {open,workers,captures}=setup()
  open('a').client.release()
  workers[0].send({progress:42})
  open('b').client.release()
  open('a').client.release()
  const again=open('a')
  await Promise.resolve()
  assert.deepEqual(again.messages,[{progress:42}])
  again.client.release(true)
  assert.ok(workers[0].terminated)
  assert.ok(!workers[1].terminated)
  const next=open('a')
  workers[0].send({ready:true})
  assert.deepEqual(next.messages,[])
  assert.deepEqual(captures,['a','b','a'])
})

test('queued inputs are frozen and the selected clip goes next, even after a worker error',async()=>{
  const {open,workers,captures}=setup({parallel:1})
  const first=open('a')
  const input={body:new Float32Array([1])}
  open('b',input).client.release()
  input.body[0]=2
  open('c').client.release()
  const b=open('b')
  assert.equal(workers.length,1)
  workers[0].send({error:'failed'})
  await Promise.resolve()
  assert.deepEqual(first.errors,['failed'])
  assert.deepEqual(b.errors,[])
  assert.equal(workers[1].sent[0].body[0],1)
  workers[1].send({ready:true})
  assert.equal(workers[2].sent[0].key,'c')
  open('a')
  assert.deepEqual(captures,['a','b','c','a'])
})

test('decoder eviction is least recently used and cannot evict a running bake',async()=>{
  const {open,workers}=setup({warm:2})
  open('busy').client.release()
  for(const id of ['a','b']){
    open(id).client.release()
    workers.at(-1).send({ready:true})
  }
  open('a').client.release()
  open('c').client.release()
  workers.at(-1).send({ready:true})
  await Promise.resolve()
  assert.deepEqual(workers.map(w=>w.terminated),[false,false,true,false])
})

test('a forced replacement leaves the displayed loop running until release',()=>{
  const {open,workers}=setup()
  const old=open('a')
  workers[0].send({ready:true})
  const fresh=open('a',{rebuild:true},true)
  assert.ok(!workers[0].terminated)
  assert.equal(workers[1].sent[0].rebuild,true)
  workers[1].send({ready:true})
  old.client.release()
  assert.deepEqual(workers.map(w=>w.terminated),[true,false])
  fresh.client.release()
  open('a')
  assert.equal(workers.length,2)
})

test('queue pressure only drops unstarted requests and a canceled snapshot never runs',()=>{
  const {open,workers,captures}=setup({parallel:1,queued:2})
  open('running').client.release()
  open('oldest').client.release()
  open('middle').client.release()
  const last=open('latest')
  assert.equal(last.client.queued,true)
  last.client.release(true)
  assert.equal(workers.length,1)
  assert.equal(workers[0].terminated,false)
  workers[0].send({ready:true})
  assert.equal(workers[1].sent[0].key,'middle')
  workers[1].send({ready:true})
  assert.equal(workers.length,2)
  open('oldest')
  assert.deepEqual(captures,['running','oldest','middle','latest','oldest'])
})

test('a synchronous worker startup failure leaves the slot available for retry',async()=>{
  let attempts=0
  const jobs=previewJobs(()=>{
    if(++attempts===1)throw Error('unavailable')
    return {postMessage(){}}
  },{parallel:1})
  const acquire=()=>jobs.acquire('a',()=>({input:{}}))
  const failed=acquire()
  let error
  failed.onerror=e=>{error=e}
  await Promise.resolve()
  assert.equal(error.message,'unavailable')
  failed.release()
  assert.equal(acquire().queued,false)
  assert.equal(attempts,2)
})

test('a failed preview worker is dropped and the next request starts its own',async()=>{
  const workers=[]
  const jobs=previewJobs(()=>{
    const worker={postMessage(){},terminate(){worker.ended=true}}
    workers.push(worker)
    return worker
  })
  const open=()=>jobs.acquire('loop',()=>({input:{}}),false)
  open().release()
  const again=open()
  assert.equal(workers.length,1,'a released bake is picked up again')
  const failure=new Promise(resolve=>{again.onerror=resolve})
  workers[0].onmessage({data:{error:'Dismissed',name:'AbortError'}})
  assert.equal((await failure).name,'AbortError')
  assert.ok(workers[0].ended)
  open().release(true)
  assert.equal(workers.length,2)
  assert.ok(workers[1].ended)
})
