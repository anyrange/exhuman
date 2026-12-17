import assert from 'node:assert/strict'
import test from 'node:test'
import * as T from 'three'
import {N,stride,settings} from '../../src/hair-studio/curves.js'
import {strands} from '../../src/hair-studio/render.js'
import {createStrandShadows} from '../../src/hair-studio/strand-shadow.js'

function fixture(t){
  const count=24,groom={...settings('custom'),density:count,strandDetail:true}
  const out=new Float32Array(count*stride),times=new Float32Array(count*N)
  for(let f=0;f<count;f++)for(let j=0;j<N;j++){
    out.set([0,1.68-.01*j,.02],f*stride+3*j)
    times[f*N+j]=j*.5
  }
  const fibers={out,times,ids:new Uint16Array(count),shade:new Float32Array(count).fill(1)}
  const view=strands({wispStart:1},{out:out.slice(0,stride)},groom,null,fibers)
  const group=new T.Group(),skull=new T.Group(),body=new T.Mesh(new T.BufferGeometry(),new T.MeshStandardMaterial())
  body.receiveShadow=true
  skull.add(view.mesh)
  group.add(skull,body)
  const camera=new T.PerspectiveCamera()
  const renderer={shadowMap:{enabled:true},capabilities:{maxTextures:16}}
  const surface={material:body.material,uniforms:{customBlend:{value:1},makeupOn:{value:true}}}
  const shadows=createStrandShadows(group,{view},surface)
  const prepare=()=>{
    group.updateMatrixWorld()
    camera.updateMatrixWorld()
    shadows.prepare(renderer,camera)
  }
  const compile=()=>{
    const shader={...T.ShaderLib.standard,uniforms:{}}
    body.material.onBeforeCompile(shader,renderer)
    return shader
  }
  t.after(()=>{shadows.dispose();view.dispose();body.material.dispose();body.geometry.dispose()})
  return {groom,group,skull,body,surface,camera,renderer,shadows,prepare,compile,view}
}

test('only the current figure borrows the fitted grid, including shared garment submaterials',t=>{
  const {body,group,view,shadows,prepare,compile,skull,camera}=fixture(t)
  const source=body.material,chunk=T.ShaderChunk.lights_fragment_begin
  source.defines.SKIN_TEST=1
  source.defaultAttributeValues={test:[0]}
  source.onBeforeCompile=shader=>{shader.uniforms.tint={value:12}}
  source.customProgramCacheKey=()=>'custom-skin'
  const external=new T.Mesh(body.geometry,source),flat=new T.MeshBasicMaterial()
  const original=[source,flat],cloth=new T.Mesh(body.geometry,original)
  group.add(cloth)
  cloth.receiveShadow=true
  prepare()
  const material=body.material
  assert.notEqual(material,source)
  assert.equal(external.material,source)
  assert.deepEqual(cloth.material,[material,flat])
  assert.equal(material.defines.SKIN_TEST,1)
  assert.equal(material.defaultAttributeValues,source.defaultAttributeValues)
  assert.equal(material.customProgramCacheKey(),'custom-skin-strand-shadow')
  const {vertexShader,fragmentShader,uniforms}=compile()
  const grid=view.mesh.material.uniforms.extinction.value
  assert.equal(uniforms.tint.value,12)
  assert.equal(uniforms.strandDensity.value,grid)
  assert.match(vertexShader,/sampler3D strandDensity/)
  assert.doesNotMatch(fragmentShader,/sampler3D strandDensity/)
  assert.match(fragmentShader,/directLight\.color\*=vStrandLight/)
  assert.equal(T.ShaderChunk.lights_fragment_begin,chunk)
  shadows.restore()
  assert.equal(body.material,source)
  assert.equal(cloth.material,original)
  assert.equal(source.customProgramCacheKey(),'custom-skin')
  source.color.set('#282454')
  skull.rotation.x=.31
  camera.position.set(1,2,3)
  camera.lookAt(.1,1,0)
  prepare()
  assert.equal(body.material,material)
  assert.ok(body.material.color.equals(source.color))
  const point=new T.Vector3(.01,1.61,.07)
  const projected=point.clone().applyMatrix4(view.mesh.matrixWorld).applyMatrix4(camera.matrixWorldInverse)
  assert.ok(projected.applyMatrix4(uniforms.viewToStrand.value).distanceTo(point)<1e-9)
  assert.equal(uniforms.strandDensity.value,grid)
  let released=0
  material.addEventListener('dispose',()=>released++)
  shadows.dispose()
  assert.equal(released,1)
  assert.equal(body.material,source)
  assert.equal(uniforms.strandDensity.value,null)
  flat.dispose()
})

test('disabled shadows, hidden or suspended hair and legacy strands leave materials untouched',t=>{
  const {body,view,skull,renderer,camera,groom,prepare,compile,shadows}=fixture(t)
  const original=body.material
  const off=()=>{
    prepare()
    assert.equal(body.material,original)
    shadows.restore()
  }
  const enabled=()=>{
    prepare()
    assert.notEqual(body.material,original)
    assert.equal(compile().uniforms.strandDensity.value,view.mesh.material.uniforms.extinction.value)
    shadows.restore()
  }
  enabled()
  for(const [o,k] of [[skull,'visible'],[view.mesh,'visible'],[view.mesh.material,'visible'],
                     [body,'receiveShadow'],[renderer.shadowMap,'enabled']]){
    o[k]=false
    off()
    o[k]=true
  }
  view.mesh.layers.set(1)
  off()
  camera.layers.enable(1)
  enabled()
  view.suspend()
  off()
  view.resume()
  enabled()
  view.update({hairColor:'#aaaaaa',groom:{...groom,strandDetail:false}})
  off()
  view.update({hairColor:'#aaaaaa',groom})
  enabled()
})

test('a projected jewelry mask only shares the minimum texture budget with inactive skin maps',t=>{
  const {body,surface,renderer,prepare,compile,shadows}=fixture(t)
  const {material,uniforms:u}=surface
  material.defines.JEWELRY_SLOTS=1
  material.onBeforeCompile=shader=>{
    shader.fragmentShader='uniform float customBlend;\nuniform bool makeupOn;\n'+shader.fragmentShader
  }
  prepare()
  assert.equal(body.material,material)
  shadows.restore()
  u.customBlend.value=0
  prepare()
  assert.match(compile().fragmentShader,/const float customBlend=0\.;/)
  shadows.restore()
  u.customBlend.value=1;u.makeupOn.value=false
  prepare()
  const shader=compile().fragmentShader
  assert.match(shader,/const bool makeupOn=false;/)
  assert.match(shader,/uniform float customBlend;/)
  shadows.restore()
  u.makeupOn.value=true
  renderer.capabilities.maxTextures=32
  prepare()
  assert.notEqual(body.material,material)
  assert.match(compile().fragmentShader,/uniform bool makeupOn;/)
  shadows.restore()
})

function center({strandDensity,strandGrid}){
  const {data,width}=strandDensity.value.image
  const {x,w}=strandGrid.value
  let total=0,sum=0
  for(let i=0;i<data.length;i++){
    total+=data[i]
    sum+=data[i]*(i%width)
  }
  assert.ok(total>0)
  return x+sum/(total*w)
}

test('neutral dense and compact contacts keep the full resolution rest field',t=>{
  const {view,prepare,compile,shadows}=fixture(t)
  const rest=view.mesh.material.uniforms.extinction.value
  const count=view.fibers.ids.length*N
  for(const slots of [undefined,new Uint32Array(count).fill(1)]){
    const offsets=new Uint8Array(4096)
    for(let i=0;i<(slots?1:count);i++)offsets.set([128,128,128,255],i*4)
    for(const value of [128,137,128]){
      offsets[2]=value
      view.useContact(offsets,slots)
      prepare()
      assert.equal(compile().uniforms.strandDensity.value===rest,value===128)
      shadows.restore()
    }
  }
})

test('moving shadows follow trimmed guides and dense or compact contacts, then restore the full fit',t=>{
  const {view,prepare,compile,shadows,camera}=fixture(t)
  prepare()
  const {uniforms}=compile(),rest=uniforms.strandDensity.value
  shadows.restore()
  const update=()=>{prepare();shadows.restore()}
  const delta=view.motion.image.data
  for(let j=0;j<N;j++)delta[j*4]=j<12?.032:.16
  view.motion.needsUpdate=true
  update()
  const moving=uniforms.strandDensity.value
  const version=moving.version
  assert.notEqual(moving,rest)
  assert.ok(Math.abs(center(uniforms)-.032)<.001)
  camera.rotation.x=.23
  update()
  assert.equal(moving.version,version)
  const offsets=new Uint8Array(4096).fill(128)
  for(let i=0;i<1024;i++)offsets[4*i]=140
  view.useContact(offsets)
  update()
  assert.ok(Math.abs(center(uniforms)-.044)<.001)
  const slots=new Uint32Array(view.fibers.ids.length*N).fill(1)
  offsets[0]=106
  view.useContact(offsets,slots)
  update()
  assert.ok(Math.abs(center(uniforms)-.010)<.001)
  assert.equal(uniforms.strandDensity.value,moving)
  view.useContact()
  view.resetMotion()
  update()
  assert.equal(uniforms.strandDensity.value,rest)
  let disposed=0
  moving.addEventListener('dispose',()=>disposed++)
  view.suspend();view.resume()
  update()
  assert.equal(disposed,1)
  assert.notEqual(uniforms.strandDensity.value,rest)
  assert.equal(uniforms.strandDensity.value,view.mesh.material.uniforms.extinction.value)
})

test('the first active motion sample shares the rest lattice and blends without history',t=>{
  const {view,prepare,compile,shadows}=fixture(t)
  prepare()
  const {uniforms}=compile(),rest=uniforms.strandDensity.value
  shadows.restore()
  const sample=mm=>{
    for(let j=0;j<N;j++)view.motion.image.data[j*4]=mm*.001
    view.motion.needsUpdate=true
    prepare();shadows.restore()
    return center(uniforms)
  }
  assert.ok(Math.abs(sample(2.01))<.0001)
  const transition=sample(5)
  assert.ok(transition>.00025&&transition<.0045)
  assert.ok(Math.abs(sample(12)-.012)<.001)
  assert.equal(sample(5),transition)
  sample(0)
  assert.equal(uniforms.strandDensity.value,rest)
})
