import test from 'node:test'
import assert from 'node:assert/strict'
import {buildFrames} from '../../src/hair-studio/locks/frames.js'
import {gameShake} from '../../src/hair-studio/locks/game-clip.js'
import {clipFor} from '../../src/hair-studio/locks/game-rig.js'
import {scalpField} from '../../src/hair-studio/scalp-field.js'
import {size} from '../../src/hair-studio/contact.js'

test('Shake snapshots a fan byte per station and preserves the phone motion clip',()=>{
  const out=new Float32Array(72)
  for(let j=0;j<24;j++)out.set([.12,1.71-.012*j,.016],3*j)
  const frames=buildFrames({out,ids:[0],holds:[.28],zones:[2],cut:'custom'},{groups:[[0]],representatives:[0]})
  const rig={frames,parent:new Uint16Array(1),parentCount:1}
  const scalp=scalpField({anchor:new Float32Array(),triangles:[]}).data
  const contact=new Uint8Array(size.reduce((a,b)=>a*b)).fill(248)
  const clip=gameShake(rig,{}, {scalp,contact})
  assert.equal(clip.support,undefined)
  assert.equal(clip.motion.length,90)
  assert.equal(clip.fan.length,90)
  assert.equal(new Set(clip.fan.map(f=>f.buffer)).size,90)
  assert.ok(clip.fan.every(f=>f instanceof Uint8Array&&f.length===24))
  const phone=clipFor(1,clip)
  assert.equal(phone.motion,clip.motion)
  assert.equal(phone.name,'Shake')
  assert.equal(phone.fps,30)
  assert.ok(phone.sample&&!phone.loop)
})
