import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {test} from 'node:test'
import {gzipSync,gunzipSync} from 'node:zlib'
import {SetupError} from '../../services/character-download.mjs'
import {checkPython} from '../../services/character-head/index.mjs'
import {motionParts} from '../../services/character-motion/index.mjs'
import {packArchive,repackArchive} from '../../services/character-tools/archive.mjs'
import {pythonFailure,verifiedOutput} from '../../services/character-tools/results.mjs'

test('motion uses fixed XYZ composition, signed zeros and continuous rotations without SciPy',async t=>{
  const {available,python}=await checkPython({modules:['numpy']})
  if(!available)return t.skip('NumPy is not installed')
  execFileSync(python,['-IB','-c',`
import runpy
import numpy as np
m=runpy.run_path('services/character-motion/convert.py')
angles=np.zeros((2,4,3),dtype=np.float32)
angles[:,1]=[90,90,0]
angles[:,2]=[0,0,-90]
angles[:,3,0]=[179,-179]
q=m['rotations'](angles)
assert np.allclose(q[0,0],[-2**-.5,0,0,2**-.5])
assert np.allclose(q[0,1],[.5,-.5,.5,.5])
assert np.allclose(q[0,2],[0,0,2**-.5,2**-.5])
assert np.all((q[1]*q[0]).sum(axis=-1)>0)
assert np.allclose((q*q).sum(axis=-1),1)
zero=m['rotations'](np.zeros((1,2,3)))[0,1]
assert zero.tolist()==[0.,0.,0.,1.]
assert not np.signbit(zero).any()
angles[0,0,1]=1
try:
    m['rotations'](angles)
except ValueError:
    pass
else:
    raise AssertionError('animated root would be lost')
`])
})

test('repacking normalizes the container only and never accepts a substitute model',()=>{
  const raw=Buffer.from('synthetic channel'.repeat(500))
  const other=gzipSync(raw,{level:1})
  for(const [key,level] of [
    ['Runtime/posing/skin-v1.bin',6],['Runtime/head/conform-v1.bin',2],
    ['Runtime/dna/assembly-v1.bin',7],['Runtime/epic/eyes/picker.bin',4],
    ['Runtime/epic/makeup/CatEye.bin',6]
  ]){
    const canonical=repackArchive(key,other)
    assert.equal(canonical[9],19)
    assert.deepEqual(canonical,packArchive(raw,level))
    assert.deepEqual(gunzipSync(canonical),raw)
    assert.throws(()=>verifiedOutput(key,other),SetupError)
    assert.throws(()=>verifiedOutput(key,other.subarray(0,14)),SetupError)
  }
  const table=blob=>Buffer.from('export const count=2\nexport const packed="'+blob.toString('base64')+'"\n')
  const solver='Tables/posing/solver-data.js'
  assert.deepEqual(repackArchive(solver,table(other)),table(packArchive(raw,9)))
  assert.throws(()=>verifiedOutput(solver,table(other)),SetupError)
  assert.equal(repackArchive('Runtime/motion/Idle.fmo',other),undefined)
})

test('motion failures distinguish size, raw content and process errors without exposing paths',()=>{
  assert.throws(()=>motionParts(Buffer.alloc(10)),/returned 10 bytes/)
  assert.throws(()=>motionParts(Buffer.alloc(2371387)),/before compression.*SHA-256 [a-f0-9]{64}/)
  const error=pythonFailure('Standing motion',{code:3,stderr:'File "/private/place/convert.py", line 77\nValueError: secret'})
  assert.ok(error instanceof SetupError)
  assert.match(error.message,/Python exit 3, converter line 77/)
  assert.doesNotMatch(error.message,/private|place|secret/)
})
