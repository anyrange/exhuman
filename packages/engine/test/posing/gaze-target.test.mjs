import test from 'node:test'
import assert from 'node:assert/strict'
import {Matrix4,Vector3} from 'three'
import {eyeFrame,gazeAt} from '../../src/posing/gaze-target.ts'

const at=(m,x,y,z)=>gazeAt(m,new Vector3(x,y,z))

test('gaze points to the right of the character and up, and says when the eyes cannot turn that far',()=>{
  const eyes=new Matrix4().setPosition(0,1.6,0)
  assert.deepEqual(at(eyes,0,1.6,2),{x:0,y:0,limited:false})
  const side=at(eyes,-Math.tan(20*Math.PI/180),1.6,1)
  assert.ok(Math.abs(side.x-.5)<1e-9&&side.y===0)
  assert.ok(at(eyes,0,1.9,1).y>0&&at(eyes,0,1.2,1).y<0)
  assert.deepEqual(at(eyes,-3,1.6,1),{x:1,y:0,limited:true})
  assert.equal(at(eyes,0,1.6,-1),null)
})

test('a turned head is made up for by the eyes',()=>{
  const eyes=new Matrix4().makeRotationY(20*Math.PI/180).setPosition(.1,1.6,.05)
  assert.ok(Math.abs(at(eyes,.1,1.6,3).x-.5)<1e-9)
})

test('the eye frame follows a moved and turned head',()=>{
  const anchor=new Float32Array(3*22000)
  const set=(id,x,y,z)=>anchor.set([x,y,z],3*id)
  set(9958,.05,1.6,.08);set(15954,-.05,1.6,.08);set(2949,0,1.65,.1);set(2970,0,1.58,.1)
  const ball=x=>Float32Array.from([x-.01,1.6,.06,x+.01,1.62,.08])
  const head={anchor,eyeLeft:ball(.03),eyeRight:ball(-.03)}
  const move=new Matrix4().makeRotationY(.4).setPosition(.2,-.1,.3),positions=anchor.slice()
  for(const id of [9958,15954,2949,2970])
    new Vector3().fromArray(anchor,3*id).applyMatrix4(move).toArray(positions,3*id)
  const goal=new Vector3(.4,1.2,2),frame=eyeFrame({head,positions})
  const middle=new Vector3(0,1.61,.07).applyMatrix4(move)
  assert.ok(new Vector3().setFromMatrixPosition(frame).distanceTo(middle)<1e-6)
  const still=at(eyeFrame({head,positions:anchor}),...goal.clone().applyMatrix4(move.clone().invert()))
  const moved=gazeAt(frame,goal)
  assert.ok(Math.abs(still.x-moved.x)<1e-5&&Math.abs(still.y-moved.y)<1e-5)
  assert.equal(eyeFrame({head:null,positions}),null)
})
