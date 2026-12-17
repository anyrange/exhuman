import test from 'node:test'
import assert from 'node:assert/strict'
import {cuts,preset,settings,style,children,stride,N,validateGroom} from '../../src/hair-studio/curves.js'
import {simulate,dt,shakeForce} from '../../src/hair-studio/dynamics.js'
import {decodeAsset,encodeAsset} from '../../src/hair-studio/import.js'
import {example} from '../../src/hair-studio/example.js'

test('every cut has stable guide IDs, finite fibers and pinned roots during movement',()=>{
  for(const cut of Object.keys(cuts)){
    const base=preset(cut),s=settings(cut)
    const roots=base.src.filter((v,i)=>i%stride<3)
    const result=style(base,s,roots),a=children(base,result,s,1000)
    assert.ok(a.out.every(Number.isFinite))
    assert.deepEqual(a.out,children(base,result,s,1000).out)
    const sim=simulate(result,s)
    for(let j=0;j<32;j++)sim.step(dt*j,shakeForce(dt*j))
    assert.notDeepEqual(sim.p,result.out)
    assert.ok(sim.p.every(x=>Number.isFinite(x)&&Math.abs(x)<3))
    assert.deepEqual(sim.p.filter((v,i)=>i%stride<3),roots)
  }
})

test('comb edits are local and reversible and motion respects pinning',()=>{
  const base=preset('waves'),s=settings(),roots=base.src.filter((v,i)=>i%stride<3)
  const original=style(base,s,roots)
  s.edits.push({op:'Comb',t:.8,delta:[.01,0,0],hits:[[1,1]]})
  const combed=style(base,s,roots)
  assert.deepEqual(combed.out.slice(2*stride),original.out.slice(2*stride))
  assert.notDeepEqual(combed.out,original.out)
  s.edits.pop()
  assert.deepEqual(style(base,s,roots),original)
  s.edits.push({op:'Pin',t:.3,delta:[0,0,0],hits:[[0,1]]})
  assert.ok(style(base,s,roots).holds[0]>.95)
})

test('bad archive counts, missing wigs and malformed brush strokes are rejected',()=>{
  const g=settings()
  validateGroom(g,false)
  assert.throws(()=>validateGroom({...g,density:50000000},false))
  assert.throws(()=>validateGroom({...g,cut:'custom'},false))
  assert.throws(()=>validateGroom({...g,edits:[{op:'Comb'}]},false))
})

test('compact wig asset round-trips and invalid triangle references fail',()=>{
  const wig=example()
  assert.deepEqual(decodeAsset(encodeAsset(wig)),wig)
  wig.indices[0]=999999
  assert.throws(()=>decodeAsset(encodeAsset(wig)))
})

