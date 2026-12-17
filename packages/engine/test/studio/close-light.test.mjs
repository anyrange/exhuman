import test from 'node:test'
import assert from 'node:assert/strict'
import {Scene,Color,Vector3,MathUtils} from 'three'
import {makeLight} from '../../src/studio/rig-light.js'

test('a local key holds its aim and illuminance through a change in distance',()=>{
  const scene=new Scene(),rig=makeLight(scene)
  const point=[.01,.98,.11]
  const settings={keySpot:true,keyTarget:[...point],keyShadow:89,lightAngle:54,keyElevation:39,
    keyColor:'#f5ffde',keyPower:94,keyCone:55,keyFeather:26,ambientColor:'#ad684a'}
  const count=scene.children.length
  for(const cm of [40,75,115,250]){
    rig.setMood('daylight',{...settings,keyDistance:cm})
    const lamp=rig.activeKey
    assert.ok(lamp.isSpotLight&&lamp.castShadow&&lamp.visible)
    assert.equal(rig.key.visible,false)
    assert.equal(scene.children.length,count+2)
    assert.deepEqual(lamp.target.position.toArray(),point)
    const delta=lamp.position.clone().sub(lamp.target.position)
    assert.ok(Math.abs(delta.length()-cm*.01)<1e-10)
    const axis=rig.key.position.clone().sub(rig.key.target.position)
    assert.ok(delta.normalize().distanceTo(axis.normalize())<1e-10)
    assert.ok(Math.abs(lamp.intensity/(cm*.01)**2-2.3*.94)<1e-10)
    assert.deepEqual(lamp.color,new Color('#f5ffde'))
    assert.equal(lamp.angle,MathUtils.degToRad(27.5))
    assert.equal(lamp.penumbra,.26)
    assert.equal(lamp.shadow.intensity,.89)
    assert.deepEqual(rig.hemi.color,new Color('#ad684a'))
    assert.deepEqual(rig.hemi.groundColor,rig.hemi.color)
  }
  settings.keyTarget[0]=91
  const spot=rig.activeKey
  assert.deepEqual(spot.target.position.toArray(),point)
  rig.setMood()
  assert.equal(rig.activeKey,rig.key)
  assert.ok(!spot.visible&&rig.key.visible)
  assert.deepEqual(rig.hemi.color,new Color(0xeceeff))
  assert.deepEqual(rig.hemi.groundColor,new Color(0xffece9))
  assert.deepEqual(rig.key.color,new Color(0xfff4ea))
  rig.dispose()
  assert.equal(scene.children.length,count)
})

test('fallback settings are finite and an extreme tint does not produce negative light',()=>{
  const rig=makeLight(new Scene())
  rig.setMood('daylight',{keySpot:true,keyDistance:-20,keyColor:'#ff0000',keyWarmth:100,
    keyTarget:[null,0,1],keyCone:Infinity,keyFeather:180})
  const lamp=rig.activeKey
  assert.deepEqual(lamp.target.position,new Vector3(0,1,0))
  assert.ok(Math.abs(lamp.target.position.distanceTo(lamp.position)-.25)<1e-10)
  assert.equal(lamp.angle,MathUtils.degToRad(24))
  assert.equal(lamp.penumbra,1)
  assert.ok(lamp.color.toArray().every(v=>v>=0))
  rig.dispose()
})

test('fill keeps an independent location, color and beam, with only one shadow caster',()=>{
  const scene=new Scene(),rig=makeLight(scene)
  const count=scene.children.length,normal=rig.fill.position.clone()
  const settings={fillSpot:true,fillColor:'#fc9b71',fillPower:55,fillTarget:[-.06,.75,.12],
    fillDistance:95,fillCone:30,fillFeather:65,fillAngle:55,fillElevation:30}
  rig.setMood('daylight',settings)
  const fill=rig.activeFill
  assert.ok(fill.isSpotLight&&!fill.castShadow&&fill.visible&&!rig.fill.visible)
  assert.equal(rig.activeKey,rig.key)
  assert.deepEqual(fill.target.position.toArray(),settings.fillTarget)
  assert.deepEqual(fill.color,new Color(settings.fillColor))
  assert.equal(fill.angle,MathUtils.degToRad(15))
  assert.equal(fill.penumbra,.65)
  const delta=fill.position.clone().sub(fill.target.position)
  assert.ok(Math.abs(delta.length()-.95)<1e-10)
  assert.ok(Math.abs(delta.y-.475)<1e-10)
  assert.ok(Math.abs(fill.intensity/.95**2-.38*.55)<1e-10)
  const position=fill.position.clone()
  for(const angle of [-90,0,135]){
    rig.setMood('daylight',{...settings,keySpot:true,lightAngle:angle,keyTarget:[.24,1.15,.7]})
    assert.equal(rig.activeFill,fill)
    assert.deepEqual(fill.position,position)
    assert.equal(scene.children.length,count+4)
    assert.deepEqual(scene.children.filter(l=>l.isLight&&l.visible&&l.castShadow),[rig.activeKey])
  }
  rig.setMood()
  assert.ok(!fill.visible&&rig.fill.visible&&rig.activeFill===rig.fill)
  assert.deepEqual(rig.fill.position,normal)
  assert.deepEqual(rig.fill.color,new Color(0xd0defd))
  rig.dispose()
  assert.equal(scene.children.length,count)
})
