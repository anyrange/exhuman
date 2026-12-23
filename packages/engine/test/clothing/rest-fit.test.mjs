import test from 'node:test'
import assert from 'node:assert/strict'
import {restFit} from '../../src/clothing/rest-fit.ts'
import {fullFitKey} from '../../src/clothing/drape.ts'

const pose=[0,0,0,1],key='1'.repeat(24)
const saved={key,rotations:pose,offsets:'AAAAAAAA'}

test('a drape is settled for its own body, pose and cloth only, and keeps following when they change',()=>{
  const rest=restFit()
  assert.equal(rest.choose(null,key,pose,3),null)
  assert.equal(rest.state,null)
  assert.equal(rest.choose(saved,key,pose,3),saved)
  assert.equal(rest.state,'settled')
  assert.equal(rest.choose(saved,key,[0,.1,0,.995],3),saved)
  assert.equal(rest.state,'outdated')
  // The last word is the fabric, the first the body.
  for(const other of [key.slice(0,16)+'2'.repeat(8),'2'.repeat(8)+key.slice(8)]){
    assert.equal(rest.choose(saved,other,pose,3),saved)
    assert.equal(rest.state,'outdated')
  }
  assert.equal(rest.choose(saved,key,pose,3),saved)
  assert.equal(rest.state,'settled')
})

test('a drape of a different mesh is never drawn',()=>{
  const rest=restFit()
  assert.equal(rest.choose(saved,'1'.repeat(8)+'2'.repeat(8)+'1'.repeat(8),pose,3),null)
  assert.equal(rest.state,null)
  assert.equal(rest.choose(saved,key,pose,6),null)
  assert.equal(rest.choose(saved,key,[...pose,...pose],3),null)
  assert.equal(rest.state,null)
})

test('a drape of an old project counts as settled only when its whole mesh still matches',()=>{
  const points=new Float32Array([1,0,0])
  const previous={...saved,key:fullFitKey(points)+key.slice(8)}
  const rest=restFit()
  assert.equal(rest.choose(previous,key,pose,3,points),previous)
  assert.equal(rest.state,'settled')
  rest.choose(previous,key,pose,3,new Float32Array([0,0,0]))
  assert.equal(rest.state,'outdated')
})

test('a pullover is cut anew for each body, and its drape follows the same vertices',()=>{
  const rest=restFit({recut:true}),recut='2'.repeat(16)+'1'.repeat(8)
  assert.equal(rest.choose(saved,recut,pose,3),saved)
  assert.equal(rest.state,'outdated')
  assert.equal(rest.choose(saved,recut,pose,6),null)
  assert.equal(rest.choose(saved,key,pose,3),saved)
  assert.equal(rest.state,'settled')
})
