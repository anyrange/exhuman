import test from 'node:test'
import assert from 'node:assert/strict'
import {packLockMotion,unpackLockMotion,lockMotionLength} from '../../src/hair-studio/locks/codec.js'

const width=24*4
function accurate(motion,decoded){
  assert.equal(decoded.length,motion.length)
  for(let i=0;i<motion.length;i+=4){
    const length=Math.hypot(decoded[i]-motion[i],decoded[i+1]-motion[i+1],decoded[i+2]-motion[i+2])
    assert.ok(length<.000015)
    assert.ok(Math.abs(decoded[i+3]-motion[i+3])<.000017)
  }
}

test('sparse payload preserves independent twist and every mask bit, clears prior poses',()=>{
  const motion=new Float32Array(width*25)
  for(let i=0;i<24;i++){
    const k=i*width+4*i
    motion[k+i%4]=i%2?-.23931:.13245
  }
  const packet=packLockMotion(motion)
  assert.ok(packet instanceof Int16Array)
  assert.equal(packet.buffer.byteLength,packet.byteLength)
  assert.ok(packet.byteLength<motion.byteLength/15)
  assert.equal(lockMotionLength(packet),motion.length)
  const backing=new Float32Array(motion.length+8).fill(42)
  const out=backing.subarray(4,-4)
  assert.equal(unpackLockMotion(packet,out),out)
  accurate(motion,out)
  assert.ok(backing[3]===42&&backing.at(-4)===42)
  unpackLockMotion(packLockMotion(motion.fill(0)),out)
  assert.ok(out.every(x=>!x))
})

test('shared motion allows forward and backward aliases, promotes contact and twist differences',()=>{
  const rig={parent:Uint16Array.of(0,0,0,0,0),parentRepresentatives:Uint16Array.of(2)}
  const motion=new Float32Array(5*width)
  const leader=motion.subarray(2*width,3*width)
  for(let k=8;k<width;k++)leader[k]=Math.sin(k)*.21
  for(let i=0;i<5;i++)motion.set(leader,i*width)
  motion[width+10]+=.001
  motion[3*width+91]+=.002
  // The first and last rows still closely follow row 2.
  for(let k=0;k<width;k++)motion[k]+=.0000009
  const before=motion.slice()
  const packet=packLockMotion(motion,rig)
  assert.deepEqual(motion,before)
  assert.ok(packet.length<packLockMotion(motion).length*.65)
  const copy=structuredClone(packet,{transfer:[packet.buffer]})
  assert.equal(packet.byteLength,0)
  accurate(before,unpackLockMotion(copy,motion))
})

test('full-density and exceptional rows round trip without clipping or scratch aliasing',()=>{
  const motion=new Float32Array(width*8+4).subarray(4)
  for(let i=0;i<motion.length;i++)motion[i]=Math.cos(i*22.73)*.35
  motion[width-2]=.51
  motion[5*width+3]=-1.6
  const packet=packLockMotion(motion)
  const copy=packet.slice()
  packLockMotion(new Float32Array(8*width))
  assert.deepEqual(packet,copy)
  const decoded=unpackLockMotion(copy)
  accurate(motion,decoded)
  assert.equal(motion[width-2],decoded[width-2])
  assert.equal(motion[5*width+3],decoded[5*width+3])
  // Store a valid packet inside a larger buffer with odd word alignment.
  const arena=new Int16Array(packet.length+1)
  arena.set(packet,1)
  assert.deepEqual(unpackLockMotion(arena.subarray(1)),decoded)
})

test('reject invalid geometry, corrupted headers, aliases, masks and truncated rows',()=>{
  const motion=new Float32Array(width*2).fill(.1)
  const packet=packLockMotion(motion)
  assert.throws(()=>packLockMotion(motion.subarray(1)))
  assert.throws(()=>packLockMotion(motion,{parentRepresentatives:[8],parent:[0,0]}))
  motion[17]=NaN
  assert.throws(()=>packLockMotion(motion))
  assert.throws(()=>unpackLockMotion(packet,new Float32Array(width)))
  assert.throws(()=>unpackLockMotion(packet.slice(0,-1)))
  assert.throws(()=>unpackLockMotion(new Int16Array([...packet,1])))
  const bad=packet.slice()
  bad[0]=0
  assert.throws(()=>unpackLockMotion(bad))
  bad.set(packet)
  bad[2]=257
  assert.throws(()=>unpackLockMotion(bad))
  const aliases=packLockMotion(new Float32Array(width*2))
  aliases.set([-2,-1],2)
  assert.throws(()=>unpackLockMotion(aliases))
  aliases.set([-3,0],2)
  assert.throws(()=>unpackLockMotion(aliases))
})
