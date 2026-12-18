// @needs-assets
import test from 'node:test'
import assert from 'node:assert/strict'
import {readEpic} from '../../src/epic/archive.ts'
import {createNativeBody} from '../../src/epic/native.ts'
import {solveDesign} from '../../src/epic/design.ts'
import {asianPreset} from '../../src/survey/asian.ts'

const data=await readEpic()
const presets={asian:asianPreset}
const close=(actual,expected)=>assert.ok(Math.abs(actual-expected)<.0001,`${actual} vs ${expected}`)

test('Petite pin release relaxes toward the starting body, while saved coefficients reopen exactly',async()=>{
  const body=await createNativeBody(data)
  const start=solveDesign(body,presets,'asian')
  const targets={0:154,4:64}
  const locked=body.evaluate(start.raw,targets)
  const released=body.evaluate(start.raw,{},{follow:true,solve:true})
  // Recorded centimetre values from the same unposed, unsculpted body.
  close(start.values[0],167.95050)
  close(locked.values[0],154.01683)
  close(locked.values[4],63.98022)
  close(released.values[0],167.85425)
  close(released.values[4],64.06083)
  const saved=Array.from(locked.raw)
  const restored=body.evaluate(start.raw,targets,{initial:saved,solve:false})
  assert.deepEqual(restored,locked)
  assert.notEqual(restored.raw.buffer,locked.raw.buffer)
})

test('the worker retains the gesture after each transferred buffer and keeps stable Fat anchored',async t=>{
  const body=await createNativeBody(data)
  const {raw:prior}=solveDesign(body,presets,'asian')
  let response
  globalThis.self={postMessage:(result,transfer)=>{response=structuredClone(result,{transfer})}}
  t.after(()=>{delete globalThis.self})
  await import('../../src/epic/measurement-worker.ts')
  async function request(data){
    response=undefined
    await self.onmessage({data})
    assert.ok(response&&!response.error,response?.error)
    return response
  }
  assert.deepEqual(await request({root:'./'}),{ready:true})
  const initial=body.evaluate(prior,{0:166}).raw
  for(const [i,waist] of [66,68,70].entries()){
    const targets={0:166,4:waist}
    const actual=await request({id:1,targets,prior,initial})
    const expected=body.evaluate(prior,targets,i?{follow:true}:{initial})
    assert.deepEqual(actual.raw,expected.raw)
  }
  const targets={27:.25}
  const stable=await request({id:2,prior,initial,targets,anchor:initial,stableFat:true})
  assert.deepEqual(stable.anchor,initial)
  assert.deepEqual(stable.raw.slice(data.shapeCount),initial.slice(data.shapeCount))
  close(body.evaluate(stable.raw).values[27],targets[27])
})
