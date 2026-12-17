import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {resolveAsset} from '../../services/epic-paths.mjs'
import * as T from 'three'
import {keyVector,makeLight,defaultKeyElevation} from '../../src/studio/rig-light.js'
import {head,rest,data} from '../../scripts/precision/measure.mjs'
import {createPortrait} from '../../src/portrait/index.js'
import {pigmentation} from '../../src/portrait/pigment.js'
import {lashSettings} from '../../src/portrait/head-properties.js'
import {skinMaterial} from '../../src/skin/material.js'
import {complexionUniforms,featureMasks} from '../../src/portrait/complexion.js'

test('legacy key and ambient powers survive rotating, tilting, then resetting a rig',()=>{
  const rig=makeLight(new T.Scene())
  const x=new T.Vector3(-2.45,4.2,3.25),y=x.clone().sub(rig.key.target.position)
  for(const angle of [0,37,-134,179]){
    const settings={lightAngle:angle},axis=T.Object3D.DEFAULT_UP
    rig.setMood('nocturne',settings)
    assert.deepEqual(rig.key.position,x.clone().applyAxisAngle(axis,angle*Math.PI/180))
    assert.equal(rig.hemi.intensity,1.31)
    const others=[rig.fill,rig.edge,rig.back].map(l=>l.position.clone())
    for(const elevation of [-90,-30,0,23,defaultKeyElevation,80,180]){
      const next={...settings,keyElevation:elevation,ambientPower:0}
      rig.setMood('nocturne',next)
      const dir=rig.key.position.clone().sub(rig.key.target.position)
      assert.ok(Math.abs(dir.length()-y.length())<1e-8)
      assert.ok(Math.abs(T.MathUtils.radToDeg(Math.asin(dir.y/dir.length()))-T.MathUtils.clamp(elevation,-30,80))<1e-8)
      assert.ok(dir.distanceTo(keyVector(new T.Vector3(),next))<1e-8)
      assert.equal(rig.hemi.intensity,0)
      assert.deepEqual([rig.fill,rig.edge,rig.back].map(l=>l.position),others)
    }
  }
  rig.setMood()
  assert.deepEqual(rig.key.position,x)
  assert.equal(rig.hemi.intensity,1.31)
})

test('key shadow strength affects only the shadowed part of the key and resets with the scene',()=>{
  const rig=makeLight(new T.Scene())
  const power=()=>[rig.hemi,rig.key,rig.fill,rig.edge,rig.back].map(light=>light.intensity)
  const original=power()
  for(const [keyShadow,expected] of [[100,1],[-1,0],[40,.4],[140,1],[NaN,.76],[undefined,.76]]){
    rig.setMood('nocturne',{keyShadow})
    assert.equal(rig.key.shadow.intensity,expected)
    assert.deepEqual(power(),original)
  }
})

test('both exposed nostril rims retain skin pigment before lighting',()=>{
  const {anchor}=data,features=featureMasks({anchor,engine:'epic'})
  const visibility=readFileSync(resolveAsset('public/studio/epic.ao'))
  const {tint}=pigmentation(anchor)
  const sides=new Set()
  for(let i=0;i<features.length/4;i++){
    // The old tint was darkest where the mask saturated despite high visibility.
    if(anchor[3*i+1]<1.554||features[4*i+1]<.98||visibility[2*i]<170)continue
    sides.add(Math.sign(anchor[3*i]))
    for(const channel of tint.subarray(3*i,3*i+3))assert.ok(channel>.75,`dark pigment at vertex ${i}`)
  }
  assert.deepEqual(sides,new Set([-1,1]))
})

test('separate occlusion changes the lighting uniform and resets to its default',()=>{
  const skin=complexionUniforms(),m=skinMaterial(skin)
  try{
    m.update({skin:'#c69f89',skinIndirectAO:100})
    assert.equal(m.uniforms.skinRegion.value.w,1)
    m.update({skin:'#c69f89'})
    assert.equal(m.uniforms.skinRegion.value.w,0)
  }finally{m.dispose();skin.dispose()}
})

test('pose-dependent lash groups preserve roots across a blink and reset exactly',()=>{
  const portrait=createPortrait(data)
  const opts={frame:-1,hair:'none',mode:'studio',skin:new T.Color('#ddd'),hairColor:new T.Color('#321')}
  const style={FibreWidth:.97,LowerLength:.94,UpperLength:.82,Curl:.83,Fan:.58}
  assert.equal(lashSettings(style).Clumping,0)
  assert.throws(()=>lashSettings({Clumping:1.1}))
  function pose(blink,Clumping){
    const m=head.apply(rest,{expression:{blink}})
    portrait.update(m,{...opts,creatorLashes:lashSettings({...style,Clumping})})
    return portrait.group.getObjectByName('Articulated lashes').geometry.attributes.position.array.slice()
  }
  try{
    const neutral=pose(0,1)
    for(const blink of [0,.25,.65,1]){
      const bare=pose(blink,0),bundled=pose(blink,1)
      assert.ok(bundled.every(Number.isFinite))
      let changed=0
      for(let i=0;i<bare.length;i+=66){
        for(let j=i;j<i+6;j++)assert.equal(bare[j],bundled[j])
        if(Math.abs(bare[i+60]-bundled[i+60])>.00004)changed++
      }
      assert.ok(changed>100)
      assert.deepEqual(pose(blink,0),bare)
    }
    assert.deepEqual(pose(0,1),neutral)
  }finally{portrait.dispose()}
})

test('key warmth preserves luminance, never tints fill or rim light and resets on mood changes',()=>{
  const rig=makeLight(new T.Scene())
  const original=rig.setMood('daylight')
  const key=rig.key.color.clone()
  const others=()=>[rig.hemi,rig.fill,rig.edge,rig.back].map(l=>l.color.clone())
  const baseline=others()
  const luminance=c=>.2126*c.r+.7152*c.g+.0722*c.b
  for(const keyWarmth of [-100,-45,30,100]){
    rig.setMood('daylight',{keyWarmth})
    const c=rig.key.color
    assert.ok(Math.abs(luminance(c)-luminance(key))<1e-8)
    assert.ok((c.r-key.r)*keyWarmth>0&&(c.b-key.b)*keyWarmth<0)
    assert.equal(rig.key.intensity,original.key[1])
    assert.deepEqual(others(),baseline)
  }
  rig.setMood('daylight')
  assert.deepEqual(rig.key.color,key)
})
