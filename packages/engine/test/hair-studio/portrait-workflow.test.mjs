import {test} from 'node:test'
import assert from 'node:assert/strict'
import {cutBounds,cutSource} from '../../src/hair-studio/trim.ts'
import {N,stride} from '../../src/hair-studio/curves.ts'

test('source trim stops at first crossing, preserves knots, and resets without changing the original',()=>{
  const fibers=new Float32Array(2*stride)
  for(let j=0;j<N;j++){
    fibers.set([j*.001,1.63-j*.014,.04],3*j)
    fibers.set([.02,1.64-j*.003,.03],stride+3*j)
  }
  fibers[stride-2]=1.6
  const original=fibers.slice()
  const asset={fibers,src:fibers.slice(0,stride),links:new Uint16Array([0,0]),follicleIds:new Uint32Array([745,38])}
  const result=cutSource(asset,{endHeight:1500})
  assert(cutBounds(asset).max<1630)
  assert.deepEqual(result.fibers.slice(0,3),fibers.slice(0,3))
  assert.deepEqual(result.fibers.slice(stride),fibers.slice(stride))
  assert.deepEqual(result.src,result.fibers.slice(0,stride))
  assert.equal(result.src[stride-2],1.5)
  for(let j=0;j<10;j++)assert(result.src.includes(fibers[j*3+1]))
  const options={endHeight:1500,tipVariation:8}
  const varied=cutSource(asset,options)
  assert.notEqual(varied.src[stride-2],1.5)
  assert(Math.abs(varied.src[stride-2]-1.5)<=.008)
  assert.deepEqual(cutSource(asset,options),varied)
  assert.deepEqual(cutSource(asset,{}).fibers,original)
  assert.deepEqual(asset.fibers,original)
})
