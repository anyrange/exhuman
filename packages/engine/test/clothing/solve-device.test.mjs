import {test} from 'node:test'
import assert from 'node:assert/strict'
import {encode,solveGarments} from '../../src/clothing/nedo.ts'
import {garmentBackend,garmentDevice,garmentKey,garmentURL} from '../../src/clothing/cloth-host.ts'
import {restFit} from '../../src/clothing/rest-fit.ts'
import {previewJobs} from '../../src/motion/preview-jobs.ts'

test('garment jobs validate the selected device and keep authored drapes portable',async t=>{
  let backend
  t.mock.method(globalThis,'fetch',async(url,options)=>{
    assert.equal(url,garmentURL)
    assert.equal(options.headers['Cache-Control'],'no-cache')
    return Response.json({result:encode(Float32Array.of(1,2,3)),stats:{backend}})
  })
  const solve=()=>solveGarments({input:{count:1,fabric:[1,1,1,1]},maps:[[0]]},undefined,undefined,true)
  const preview=restFit({pattern:true}),key='a'.repeat(24),pose=[0,0,0,1]
  const keys=new Set()
  for(const [device,label] of [['metal','Apple Metal'],['cuda','NVIDIA CUDA'],['cpu','CPU']]){
    backend=device
    const result=await solve(),positions=[]
    result.read(0,0,positions)
    assert.deepEqual(positions,[1,2,3])
    assert.equal(garmentBackend(),device)
    assert.equal(garmentDevice(),label)
    keys.add(garmentKey('build/packet'))
    const fit={key,rotations:pose,backend}
    if(device!=='metal')assert.equal(preview.choose(null,key,pose),null)
    preview.apply(fit)
    assert.equal(preview.choose(null,key,pose),fit)
  }
  assert.equal(keys.size,3)
  assert.equal(garmentKey('build/packet',null),undefined)
  const saved={key,rotations:pose}
  preview.apply(saved)
  assert.equal(preview.choose(null,key,pose),null,'a legacy Metal preview never supplies a CPU fit')
  assert.equal(preview.choose(saved,key,pose),saved)
  backend='unknown'
  await assert.rejects(solve(),/Invalid NeDO/)
  assert.equal(garmentBackend(),'cpu')
})

test('a failed or unusable preview worker is dropped and the next request starts its own',async()=>{
  const workers=[]
  const jobs=previewJobs(()=>{
    const worker={postMessage(){},terminate(){worker.ended=true}}
    workers.push(worker)
    return worker
  },{canReuse:info=>info.stats.backend==='cuda'})
  const open=()=>jobs.acquire('loop',()=>({input:{}}),false)
  open().release()
  const again=open()
  assert.equal(workers.length,1,'a released bake is picked up again')
  const failure=new Promise(resolve=>{again.onerror=resolve})
  workers[0].onmessage({data:{error:'Dismissed',name:'AbortError'}})
  assert.equal((await failure).name,'AbortError')
  assert.ok(workers[0].ended)
  const old=open()
  old.onmessage=()=>{}
  workers[1].onmessage({data:{ready:true,stats:{backend:'metal'}}})
  old.release()
  const next=open()
  assert.ok(workers[1].ended,'a bake from another device is not reused')
  assert.equal(workers.length,3)
  next.release(true)
  assert.ok(workers[2].ended)
})
