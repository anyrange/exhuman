import test from 'node:test'
import assert from 'node:assert/strict'
import {data,head as rig} from '../../scripts/precision/measure.mjs'
import {measureHead,solveBalance} from '../../src/precision/balance/solver.js'
import {links,rf,library} from '../../src/precision/balance/geometry.js'

const read=h=>measureHead(rig,data,h).ratios
const base={preset:'lena',values:{faceWidth:8,eyeSpace:5,chinLength:12}}
function solve(head,target,params={}){
  const original=structuredClone(head)
  const result=solveBalance({rig,data,head,target,enabled:new Set(Object.keys(rf)),strength:100,...params})
  assert.deepEqual(head,original)
  return {...result,after:read({...head,values:{...head.values,...result.values}})}
}
test('Studio reference remains the mean of the original eight heads regardless of picker choices',()=>{
  const rows=['neutral','iris','lena','mira','noa','orion','kai','ari'].map(preset=>read({preset}))
  for(const {key} of links)assert.ok(Math.abs(rows.reduce((s,r)=>s+r[key],0)/rows.length-library[key])<.000001)
})
test('neutral reference ignores smile, blink and raw expressions',()=>{
  assert.deepEqual(read(base),read({...base,expression:{smile:1,blink:1},rawExpression:{jawOpen:1}}))
})
test('linking the eyes preserves a captured ratio across widths on two heads',()=>{
  for(const before of [base,{preset:'orion',values:{faceWidth:0,eyeSpace:0}}]){
    const target=read(before)
    for(const faceWidth of [-80,-40,40,80]){
      const head={...before,values:{...before.values,faceWidth}}
      const {after,values}=solve(head,target,{before,driver:'faceWidth',enabled:new Set(['eyeSpace'])})
      assert.deepEqual(Object.keys(values),['eyeSpace'])
      assert.ok(Math.abs(after.eyeSpace-target.eyeSpace)<.00055)
    }
  }
})
test('chin change links the nose and lip line without changing horizontal controls',()=>{
  const head={...base,values:{...base.values,chinLength:52}}
  const target=read(base),manual=read(head)
  const {after,values}=solve(head,target,{before:base,driver:'chinLength'})
  assert.deepEqual(Object.keys(values).sort(),['mouthHeight','noseLength'])
  for(const k of Object.keys(values))assert.ok(Math.abs(after[k]-target[k])<Math.abs(manual[k]-target[k]))
})
test('locked outline and pins protect a manual edit',()=>{
  const head={...base,values:{...base.values,eyeSpace:70}}
  const args={driver:'eyeSpace',before:base,enabled:new Set(['eyeSpace'])}
  assert.deepEqual(solve(head,read(base),args).values,{})
  args.enabled.add('outline')
  assert.deepEqual(Object.keys(solve(head,read(base),args).values),['faceWidth'])
  const pinned={...base,precision:{version:1,strength:1,points:{3896:[0,0,0,22]}}}
  const {after}=solve(pinned,rf,{enabled:new Set(['eyeSpace'])})
  assert.ok(Math.abs(after.eyeSpace-read(pinned).eyeSpace)<.0016)
})
test('RF reference converges with bounded controls, strength zero is inert',()=>{
  for(const head of [base,{preset:'orion'},{preset:'lena'}]){
    const err=a=>Object.keys(rf).reduce((s,k)=>s+(rf[k]-a[k])**2,0)
    const {values,after}=solve(head,rf)
    assert.ok(err(after)<err(read(head)))
    assert.ok(Object.values(values).every(v=>v>=-100&&v<=100))
    assert.deepEqual(solve(head,rf,{strength:0}).values,{})
  }
})
