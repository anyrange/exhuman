import test from 'node:test'
import assert from 'node:assert/strict'
import {pose} from '../support/measure.mjs'

test('corner contact localizes an aperture and releases with the jaw',()=>{
  const model=(jawOpen,lipContact)=>pose({preset:'neutral',expression:{jawOpen,lipContact}})
  const gap=(p,a,b)=>1000*(p[3*a+1]-p[3*b+1])
  const open=model(.2,0),held=model(.2,.8)
  for(const jaw of [.05,.1,.2,.25,.4]){
    const held=model(jaw,1)
    assert.ok(gap(held,3234,3378)>0)
    assert.ok(gap(held,3259,3401)<.7*gap(model(jaw,0),3259,3401))
  }
  assert.ok(gap(open,3234,3378)-gap(held,3234,3378)>1)
  assert.ok(Math.abs(gap(open,2905,12691)-gap(held,2905,12691))<.05)
  assert.deepEqual(model(0,1),model(0,0))
})
