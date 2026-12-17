import test from 'node:test'
import assert from 'node:assert/strict'
import {Worker,isMainThread,parentPort,workerData} from 'node:worker_threads'
import {once} from 'node:events'
import {rig} from '../../scripts/qa/shape.mjs'
import {readRuntime} from '../../src/epic/package-reader.js'
import {packModel} from '../../src/conform/fit-runtime.js'
import {prepareFit} from '../../src/conform/custom/config.js'

// Exercise the actual worker entry points, including structured clone and
// transfer ownership. No compiled solver is available in these workers.
if(!isMainThread){
  globalThis.WebAssembly=undefined
  globalThis.self=globalThis
  globalThis.postMessage=(value,transfer)=>parentPort.postMessage(value,transfer)
  await import(workerData)
  parentPort.on('message',data=>self.onmessage({data}))
}else{
  test('body fitting workers retain their rig and transfer independently owned results',async t=>{
    const b=await rig(),snapshot=b.base.slice()
    for(const custom of [false,true]){
      const entry=custom?'custom/worker.js':'fit-worker.js'
      const worker=new Worker(new URL(import.meta.url),{workerData:new URL('../../src/conform/'+entry,import.meta.url).href})
      t.after(()=>worker.terminate())
      async function request(payload,transfer=[]){
        worker.postMessage({id:1,...payload},transfer)
        for(;;){
          const [response]=await once(worker,'message')
          assert.ifError(response.error)
          if(!response.progress)return response.value
          if(response.progress.positionsCm)assert.equal(response.progress.positionsCm.length,b.base.length)
        }
      }
      const model=packModel(b),init={model}
      const transfer=Object.values(model).filter(ArrayBuffer.isView).map(a=>a.buffer)
      if(custom){
        init.masks=await readRuntime('epic/custom-masks.bin')
        transfer.push(init.masks.buffer)
      }
      await request({init},transfer)
      assert.equal(model.base.byteLength,0)
      for(const shift of [0,2]){
        const p=b.base.map((x,i)=>i%3?x:x+shift)
        const payload=custom?{run:prepareFit(b,p,b.triangles,{fitPose:false,fitRotation:false,preview:true,autoSolve:false,
          align:true,settings:{iterations:1,applyNeckSeamSmoothing:false}})}:
          {request:{positions:p,scale:1,flags:0,strength:1}}
        const solved=await request(payload)
        assert.equal(solved.gui.length,580)
        assert.ok(Math.abs(solved.gui[444]*100-shift)<.001)
        assert.ok(solved.reconstructedPositionsCm.every((x,i)=>Math.abs(x-p[i])<.001))
      }
      assert.deepEqual(b.base,snapshot)
    }
  })
}
