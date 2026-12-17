import test from 'node:test'
import assert from 'node:assert/strict'
import {Matrix4} from 'three'
import {surfaceFit} from '../../src/hair-studio/fit-surface.js'

function layer(){
  return {positions:new Float32Array([0,1.200499,0,.02,1.24,.05,.01,1.22,.03]),index:new Uint32Array([0,1,2])}
}
test('surface sampling tolerates tiny changes across a rounding boundary and catches cumulative movement',()=>{
  const a=layer(),matrix=new Matrix4()
  const fit=surfaceFit(null,[a],matrix)
  for(let i=0;i<6;i++){
    a.positions[1]+=.0001
    assert.equal(surfaceFit(fit,[a],matrix),fit)
  }
  a.positions[1]+=.0002
  assert.notEqual(surfaceFit(fit,[a],matrix),fit)
})
test('check all contact vertices, topology, and changes into the fitted range',()=>{
  const a=layer(),matrix=new Matrix4()
  const fit=surfaceFit(null,[a],matrix)
  assert.equal(surfaceFit(fit,[layer()],matrix),fit)
  a.index=new Uint32Array([0,2,1])
  assert.notEqual(surfaceFit(fit,[a],matrix),fit)
  a.index=new Uint32Array([0,1,2])
  a.positions[8]+=.004
  assert.notEqual(surfaceFit(fit,[a],matrix),fit)
  a.positions[7]=.6
  const legs=surfaceFit(fit,[a],matrix)
  a.positions[7]=.7
  assert.equal(surfaceFit(legs,[a],matrix),legs)
  a.positions[7]=1.1
  assert.notEqual(surfaceFit(legs,[a],matrix),legs)
  assert.notEqual(surfaceFit(fit,[layer()],new Matrix4().makeTranslation(0,.1,0)),fit)
})
