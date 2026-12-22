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
