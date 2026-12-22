import test from 'node:test'
import assert from 'node:assert/strict'
import {chinLevel,createStubble,stubbleMasks,scalpMask} from '../../src/portrait/stubble.ts'

// Synthetic head-template vertices (metres): the jaw in front of the ear lobe, the forehead and the crown.
const anchor=Float32Array.of(0.05,1.525,0.06, 0,1.63,0.105, 0,1.73,-0.02)
const [jaw,forehead,crown]=[0,3,6]
const skin={r:.6,g:.4,b:.3},hairColor={r:.02,g:.015,b:.01}
const tinted=options=>{
  const tint=new Float32Array(anchor.length).fill(1)
  createStubble(anchor).apply(tint,{skin,hairColor,...options})
  return tint
}

test('the masks find the jaw and the scalp, not the forehead',()=>{
  const rows=stubbleMasks(anchor)
  assert.deepEqual(rows.map(r=>r[0]),[jaw])
  assert.ok(rows[0][3]>0.99)
  assert.deepEqual(scalpMask(anchor).map(r=>r[0]),[crown])
})

test('stubble darkens its zones toward the hair colour and leaves the rest alone',()=>{
  const t=tinted({stubble:60})
  assert.ok(t[jaw]<0.7&&t[jaw+2]<0.7)
  assert.deepEqual([...t.subarray(forehead)],[1,1,1,1,1,1])
  assert.deepEqual([...tinted({stubble:60,stubbleJaw:0})],Array(9).fill(1))
  // A colour lighter than the skin never brightens it.
  assert.deepEqual([...tinted({stubble:60,stubbleColor:'#ffffff'})],Array(9).fill(1))
  assert.ok(tinted({stubble:90})[jaw]<t[jaw])
})

test('the scalp shade is independent of the beard',()=>{
  const t=tinted({scalpShade:80})
  assert.ok(t[crown]<0.5)
  assert.deepEqual([...t.subarray(0,6)],Array(6).fill(1))
})

test('the key changes with every input and is empty when both are off',()=>{
  const s=createStubble(anchor)
  assert.equal(s.key({skin,hairColor}),'')
  const keys=[{stubble:40},{stubble:41},{stubble:40,stubbleChin:20},{stubble:40,stubbleColor:'#202020'},{scalpShade:30},{scalpShade:30,hairColor:{r:.1,g:.1,b:.1}}]
    .map(o=>s.key({skin,hairColor,...o}))
  assert.equal(new Set(keys).size,keys.length)
})

test('the soul patch follows the chin until it gets its own level',()=>{
  assert.equal(chinLevel(.8,undefined,1),.8)
  assert.equal(chinLevel(.8,0,1),0)
  assert.equal(chinLevel(0,.6,1),.6)
  assert.equal(chinLevel(.8,.2,0),.8)
  // Away from the lip the level changes nothing.
  assert.deepEqual(tinted({stubble:60,stubbleSoul:0}),tinted({stubble:60}))
})
