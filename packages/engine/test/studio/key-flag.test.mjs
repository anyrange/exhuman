import test from 'node:test'
import assert from 'node:assert/strict'
import {Color,MeshStandardMaterial,Scene,ShaderChunk,ShaderLib} from 'three'
import {makeLight} from '../../src/studio/rig-light.js'
import {keyDiskReceiver} from '../../src/studio/key-disk.js'
import {keyFlagControls} from '../../src/studio/key-flag.js'
import {project} from '../../src/app/models.js'
import {bundle,readProject} from '../../src/app/storage.js'
import {captureFace,useFace} from '../../src/app/face-recipe.js'

const look={
  keySpot:true,keyFlag:true,keyFlagAngle:0,keyFlagDepth:50,keyFlagLength:40,
  keyFlagShift:10,keyFlagFeather:8,keyFlagColor:'#3399ff'
}
const white=[255,255,255]
const filter=new Color(look.keyFlagColor).toArray().map(v=>Math.round(v*255))
function sample(map,x,y){
  const {width,height,data}=map.image
  const i=4*(Math.floor(y*height)*width+Math.floor(x*width))
  return Array.from(data.slice(i,i+3))
}

test('a finite flag rotates with the key and leaves the fill and local lights alone',()=>{
  const rig=makeLight(new Scene())
  const update=changes=>rig.setMood('daylight',{...look,fillSpot:true,point1Power:2,...changes})
  update({keyFlag:false})
  const key=rig.activeKey
  assert.equal(key.map,null)
  const fill=rig.activeFill,point=rig.points[0]
  update({})
  assert.equal(fill.map,null)
  assert.equal(point.intensity,2)
  const map=key.map,version=map.version
  assert.deepEqual(sample(map,.75,.55),filter)
  assert.deepEqual(sample(map,.25,.55),white)
  assert.deepEqual(sample(map,.75,.34),white)
  assert.deepEqual(sample(map,.75,.86),white)
  for(const [i,v] of sample(map,.5,.55).entries())assert.ok(Math.abs(v-(255+filter[i])*.5)<12)
  update({lightAngle:-27,keyTarget:[.2,.7,.1],keyDistance:80,keyCone:25})
  assert.equal(key.map,map)
  assert.equal(map.version,version)
  update({keyFlagAngle:90})
  assert.equal(key.map,map)
  assert.equal(map.version,version+1)
  assert.deepEqual(sample(map,.45,.75),filter)
  assert.deepEqual(sample(map,.75,.55),white)
  update({keyFlagColor:'#ffffff'})
  assert.ok(map.image.data.every(x=>x===255))
  update({keyFlagColor:'invalid'})
  assert.deepEqual(sample(map,.75,.55),[0,0,0])
  rig.dispose()
})

test('turning off the flag or spot releases the map, including on rig disposal',()=>{
  const rig=makeLight(new Scene())
  let disposed=0
  for(const change of [{keyFlag:false},{keySpot:false},null]){
    rig.setMood('softbox',look)
    const spot=rig.activeKey
    spot.map.addEventListener('dispose',()=>disposed++)
    if(change)rig.setMood('softbox',{...look,...change})
    else rig.dispose()
    assert.equal(spot.map,null)
  }
  assert.equal(disposed,3)
})

test('skin evaluates the projected flag with or without a disk and reuses uniform bindings',()=>{
  const rig=makeLight(new Scene()),material=new MeshStandardMaterial()
  const receiver=keyDiskReceiver(material)
  const stock=ShaderLib.standard.fragmentShader,chunk=ShaderChunk.lights_fragment_begin
  function compile(){
    const shader={fragmentShader:stock,uniforms:{}}
    receiver.compile(shader)
    return shader
  }
  rig.setMood('daylight',look)
  receiver.update(0,rig.activeKey)
  const first=compile(),version=material.version
  assert.match(first.fragmentShader,/spotColor=vec4\(studioKeyFlag\(spotLightCoord.xy\)/)
  assert.doesNotMatch(first.fragmentShader,/keyDiskShadow/)
  assert.deepEqual(first.uniforms.flagTint.value,new Color(look.keyFlagColor))
  rig.setMood('daylight',{...look,keyFlagAngle:90,keyFlagDepth:30})
  receiver.update(0,rig.activeKey)
  assert.equal(material.version,version)
  assert.equal(first.uniforms.flagAxis.value.y,1)
  assert.equal(first.uniforms.flagAxis.value.z,.2)
  receiver.update(1,rig.activeKey)
  const disk=compile()
  assert.match(disk.fragmentShader,/spotColor=vec4\(studioKeyFlag\(spotLightCoord.xy\)/)
  assert.match(disk.fragmentShader,/keyDiskShadow\( spotShadowMap/)
  assert.equal(disk.uniforms.flagAxis,first.uniforms.flagAxis)
  rig.setMood('softbox')
  receiver.update(0,rig.activeKey)
  assert.equal(compile().fragmentShader,stock)
  assert.equal(compile().uniforms.flagAxis,first.uniforms.flagAxis)
  assert.equal(ShaderChunk.lights_fragment_begin,chunk)
  rig.dispose()
  material.dispose()
})

test('flag settings are bounded on import and travel only with optional face lighting',async()=>{
  const state=project('neutral'),old=captureFace(state)
  const legacy=await readProject(await bundle(state))
  assert.ok(!Object.hasOwn(legacy.look,'keyFlag'))
  Object.assign(state.look,look)
  const opened=await readProject(await bundle(state)),face=captureFace(opened)
  for(const [id,v] of Object.entries(look)){
    assert.equal(opened.look[id],v)
    assert.equal(face.lighting[id],v)
    assert.ok(!Object.hasOwn(face.look,id))
  }
  useFace(opened,old,false)
  assert.equal(opened.look.keyFlag,true)
  useFace(opened,old,true)
  assert.ok(!Object.hasOwn(opened.look,'keyFlag'))
  useFace(opened,face,true)
  assert.equal(opened.look.keyFlagColor,look.keyFlagColor)
  for(const limit of ['max','min']){
    for(const control of keyFlagControls)state.look[control.id]=limit==='max'?999:-999
    const bounded=await readProject(await bundle(state))
    for(const control of keyFlagControls)assert.equal(bounded.look[control.id],control[limit])
  }
  Object.assign(state.look,{keyFlag:'yes',keyFlagColor:{},keyFlagFeather:'bad'})
  const invalid=await readProject(await bundle(state))
  for(const id of ['keyFlag','keyFlagColor','keyFlagFeather'])assert.ok(!Object.hasOwn(invalid.look,id))
})
