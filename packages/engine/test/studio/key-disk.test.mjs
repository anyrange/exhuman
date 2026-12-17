import test from 'node:test'
import assert from 'node:assert/strict'
import {MeshStandardMaterial,Scene,ShaderChunk,ShaderLib,Vector3} from 'three'
import {keyDiameterLimit} from '../../src/studio/close-light.js'
import {keyDiskScale,keyDiskReceiver} from '../../src/studio/key-disk.js'
import {makeLight} from '../../src/studio/rig-light.js'

test('a disk casts a penumbra proportional to the physical gap at any key distance and cone',()=>{
  const scene=new Scene(),rig=makeLight(scene)
  for(const [cm,angle] of [[35,16],[90,52],[250,124]]){
    rig.setMood('daylight',{keySpot:true,keyDistance:cm,keyCone:angle})
    scene.updateMatrixWorld()
    const key=rig.activeKey,shadow=key.shadow
    shadow.updateMatrices(key)
    const depth=d=>new Vector3(0,0,-d).applyMatrix4(shadow.camera.projectionMatrix).z*.5+.5
    const receiver=cm*.01,diameter=26
    for(const gap of [0,.003,.042]){
      const blocker=receiver-gap
      const uv=keyDiskScale(key,diameter)*(depth(receiver)-depth(blocker))
      const radius=uv*2*receiver*Math.tan(key.angle)
      assert.ok(Math.abs(radius-diameter*.0005*gap/blocker)<1e-12)
    }
  }
  rig.dispose()
})

test('only a shadow-casting key spot with a positive, bounded diameter enables the disk',()=>{
  const rig=makeLight(new Scene())
  assert.equal(keyDiskScale(rig.key,40),0)
  rig.setMood('daylight',{keySpot:true,fillSpot:true})
  assert.equal(keyDiskScale(rig.activeFill,40),0)
  for(const value of [0,-1,null,NaN,Infinity,'4',undefined])assert.equal(keyDiskScale(rig.activeKey,value),0)
  const scale=keyDiskScale(rig.activeKey,keyDiameterLimit)
  assert.ok(scale>0)
  assert.equal(keyDiskScale(rig.activeKey,1e6),scale)
  rig.dispose()
})

test('a receiver keeps standard shader chunks intact and changes variant only at zero',()=>{
  const material=new MeshStandardMaterial(),receiver=keyDiskReceiver(material)
  const stock=ShaderLib.standard.fragmentShader,begin=ShaderChunk.lights_fragment_begin
  function compile(){
    const shader={uniforms:{},fragmentShader:stock}
    receiver.compile(shader)
    return shader
  }
  const initial=material.version
  receiver.update(0)
  assert.equal(compile().fragmentShader,stock)
  assert.equal(material.version,initial)
  receiver.update(1)
  const active=compile()
  assert.equal(material.version,initial+1)
  assert.ok(active.fragmentShader.includes('keyDiskShadow( spotShadowMap[ i ]'))
  assert.ok(active.fragmentShader.includes('getShadow( directionalShadowMap[ i ]'))
  assert.equal(ShaderChunk.lights_fragment_begin,begin)
  receiver.update(2)
  assert.equal(active.uniforms.keyDiskScale.value,2)
  assert.equal(material.version,initial+1)
  receiver.update(0)
  assert.equal(compile().fragmentShader,stock)
  assert.equal(material.version,initial+2)
  assert.equal(active.uniforms.keyDiskScale.value,0)
  material.dispose()
})
