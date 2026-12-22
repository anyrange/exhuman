import test from 'node:test'
import assert from 'node:assert/strict'
import {stride,settings,validateGroom} from '../../src/hair-studio/curves.ts'

test('archive validation rejects malformed, unbound and duplicate shape edits',()=>{
  for(const hits of [null,[],[null],[[0,null]],[[0,[]]],[[0,[0,...new Array(stride).fill(0)]]],
    [[480,[23,1,2,3]]],[[0,[23,1,2,3]],[0,[23,1,2,3]]],[[0,[22,1,2,3]]],
    [[0,[23,1,2,3,4]]],[[0,[23,1,NaN,3]]],[[0,[23,.5,2,3]]],[[0,[23,1,2,50001]]]])
    assert.throws(()=>validateGroom({...settings(),edits:[{op:'Shape',hits}]},false),/Invalid hairstyle data/)
})
