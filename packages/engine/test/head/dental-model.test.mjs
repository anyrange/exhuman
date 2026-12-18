import test from 'node:test'
import assert from 'node:assert/strict'
import {createDentalModel,jointValues} from '../../src/head/dental-model.ts'

// Two regions overlap at joint zero. Only the first influences the jaw.
const model=Float32Array.from([
  ...new Float32Array(2*jointValues),
  1,4, .5,-1,.5,-1, 1,2,3,-2,
  0,2,
  2,3, 2, 0,870, .25,.5, 4,-8,12, 30,60,90,
  3,4, 1, 1, 1, 0,10,-2,
  1,3, 0,0,0, 1,2,0,
  0,1,
  1,2, 1, 0, .75, 4,8,12,
  2,3, 0
])
model[0]=2
model[870*3]=30
model[jointValues+2*870*3+2]=-.5

test('regional neutral fits drive both joint poses in local translation, radians and scale',()=>{
  const solve=createDentalModel(model,[2,1])
  const actual=solve([1.5,1,.505])
  // With a single latent coordinate, the two ridge fits reduce to scalars.
  const z=5/5.01,lip=.5+3*z,jaw=-1-2*z,other=2*.505/1.01
  const expected=new Float32Array(2*jointValues)
  expected.set([2+lip+3*other,-2*lip+6*other,3*lip+9*other,
    (30+15*lip)*Math.PI/180,30*lip*Math.PI/180,45*lip*Math.PI/180])
  expected[jointValues+8]=-.5
  expected.set([0,10*jaw,-2*jaw],jointValues+9)
  assert.equal(actual.length,15660)
  assert.ok(actual.every((v,i)=>Math.abs(v-expected[i])<1e-6))
  const snapshot=actual.slice()
  assert.notDeepEqual(solve([.5,-1,0]),snapshot)
  assert.deepEqual(actual,snapshot)
  assert.deepEqual(solve([1.5,1,.505]),snapshot)
})

test('truncated data, invalid region sizes and unsafe coefficients fail before posing',()=>{
  assert.throws(()=>createDentalModel(model.subarray(0,-1),[2,1]),/layout/)
  assert.throws(()=>createDentalModel(model,[1,2]),/layout/)
  assert.throws(()=>createDentalModel(model,[2]),/layout/)
  const solve=createDentalModel(model,[2,1])
  for(const input of [[0,0],[0,0,NaN],[0,-1e4,0],[Infinity,0,0]])
    assert.throws(()=>solve(input),/coefficients/)
})
