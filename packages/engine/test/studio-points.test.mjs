import test from 'node:test'
import assert from 'node:assert/strict'
import {Scene,Color} from 'three'
import {localLights,makeLight} from '../src/studio/rig-light.js'

test('point lights are dark by default and stay in world space when the studio rotates',()=>{
  const scene=new Scene(),rig=makeLight(scene)
  const [a,b]=rig.points
  assert.equal(rig.points.length,localLights.length)
  assert.ok(rig.points.every(l=>!l.visible&&l.intensity===0))
  const setup={point1Power:2,point1X:-70,point1Y:28,point1Z:0,point1Color:'#ef9151',exposure:-1}
  rig.setMood('daylight',setup)
  assert.ok(a.visible&&!b.visible)
  assert.equal(a.intensity,1)
  assert.equal(a.decay,2)
  assert.equal(a.distance,0)
  assert.ok(a.color.equals(new Color(setup.point1Color)))
  assert.ok(Math.abs(a.position.x+.7)<1e-6&&Math.abs(a.position.y-.28)<1e-6&&a.position.z===0)
  const p=a.position.clone()
  rig.setMood('graphite',{...setup,lightAngle:123,point2Power:1.2})
  assert.ok(a.position.equals(p)&&a.visible&&b.visible)
  assert.equal(b.intensity,.6)
  rig.setMood()
  assert.ok(rig.points.every(l=>!l.visible&&l.intensity===0))
})

test('invalid local light settings stay finite and isolated',()=>{
  const rig=makeLight(new Scene()),[a,b]=rig.points
  rig.setMood('nocturne',{point1Power:Infinity,point1X:NaN,point2Power:1e6,point2Y:-500,point2Color:'oops'})
  assert.ok(!a.visible&&Number.isFinite(a.position.x))
  assert.equal(b.color.getHex(),0xffffff)
  assert.equal(b.position.y,-1)
  assert.equal(b.intensity,20)
})
