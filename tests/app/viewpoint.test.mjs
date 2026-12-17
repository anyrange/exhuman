import test from 'node:test'
import assert from 'node:assert/strict'
import {Box3,Float32BufferAttribute,PerspectiveCamera,Vector3} from 'three'
import {OrbitControls} from 'three/addons/controls/OrbitControls.js'
import {cameraTools,readViewpoint} from '../../src/studio/view.js'
import {fitGate,patchOptics,readOptics} from '../../src/studio/optics.js'
import {inspectCheek} from '../../src/skin/focus.js'
import {project} from '../../src/app/models.js'
import {bundle,readProject} from '../../src/app/storage.js'

const original={position:[0,1,2],target:[0,1,0],crop:'full',side:'both'}
const closeup={...original,crop:'handPair',up:[.6,.8,0],depth:.12,gate:9/16}

test('a saved close-up reopens with the same optics, side and framing',async()=>{
  const state=project('asian')
  state.camera={near:1,focal:44}
  state.viewpoint={...closeup,side:'right'}
  const reopened=await readProject(await bundle(state))
  assert.deepEqual(reopened.camera,state.camera)
  assert.deepEqual(reopened.viewpoint,state.viewpoint)
})

test('a roll and target-relative crop are optional, validated parts of a viewpoint',()=>{
  assert.deepEqual(readViewpoint(original),original)
  const saved=readViewpoint({...closeup,up:[3,4,0]})
  assert.ok(new Vector3(...saved.up).distanceTo(new Vector3(...closeup.up))<1e-10)
  assert.equal(saved.depth,.12)
  for(const up of [[0,0,0],[0,0,2],[0,1,0],[1,0],[NaN,1,0],null])
    assert.deepEqual(readViewpoint({...original,up}),original)
  for(const depth of [0,-1,Infinity,1e7,NaN,'0.5'])
    assert.deepEqual(readViewpoint({...original,depth}),original)
  for(const gate of [0,-1,Infinity,1e7,NaN,'0.5'])
    assert.equal(readViewpoint({...closeup,gate}).gate,undefined)
  assert.deepEqual(readViewpoint({...original,gate:.5}),original)
  assert.equal(readViewpoint({...original,target:original.position}),null)
  assert.equal(readViewpoint({...original,position:Array(3)}),null)
})

test('a portrait gate fits narrow screens without changing the camera position or lens',()=>{
  const gate=closeup.gate
  for(const state of [{focal:44},{fov:17}]){
    const {vfov}=readOptics(state,gate)
    const camera=new PerspectiveCamera(vfov,gate,.01,10)
    const corner=new Vector3(.98,.98,.96).unproject(camera)
    for(const aspect of [.36,.45,gate,1,2]){
      camera.aspect=aspect
      camera.fov=fitGate(vfov,aspect,gate)
      camera.updateProjectionMatrix()
      const p=corner.clone().project(camera)
      assert.ok(Math.abs(p.x-.98*Math.min(1,gate/aspect))<1e-10)
      assert.ok(Math.abs(p.y-.98*Math.min(1,aspect/gate))<1e-10)
      assert.equal(fitGate(vfov,aspect),vfov)
    }
  }
})

test('navigation, clipping and projection edits preserve the saved lens convention',()=>{
  for(const camera of [{focal:44,near:.8},{fov:17,near:.8},{}]){
    for(const patch of [{speed:2},{near:1.2},{far:80},{ortho:true}]){
      assert.deepEqual(patchOptics(camera,patch),{...camera,...patch})
    }
  }
  const saved={focal:44,far:80}
  assert.deepEqual(patchOptics(saved,{fov:31}),{fov:31,far:80})
  assert.deepEqual(patchOptics(saved,{near:95}),{focal:44,near:95,far:0})
  assert.deepEqual(saved,{focal:44,far:80})
})

function setup(t){
  globalThis.cancelAnimationFrame=()=>{}
  globalThis.matchMedia=()=>({matches:true})
  const camera=new PerspectiveCamera(29,.6,.01,80)
  const orbit=new OrbitControls(camera)
  const stage={
    camera,orbit,model:{},padding:()=>.8,render:()=>camera.updateMatrixWorld(),
    figure:{body:{},group:{position:new Vector3()},geometry:{
      boundingBox:new Box3(new Vector3(-.4,0,-.2),new Vector3(.4,1.8,.2))
    }},
    setCropDepth(depth,gate=0){this.cropDepth=depth;this.cropGate=gate}
  }
  const view=cameraTools(stage,{clientWidth:920,clientHeight:800})
  t.after(()=>{
    view.dispose()
    delete globalThis.cancelAnimationFrame
    delete globalThis.matchMedia
  })
  return {view,camera,orbit,stage}
}

test('a rolled close-up survives orbit, zoom and a saved camera round trip',t=>{
  const {view,camera,orbit}=setup(t)
  view.restore(closeup)
  assert.equal(view.name(),'Custom')
  const point=new Vector3(.06,1.08,0).project(camera)
  assert.ok(Math.abs(point.x)<1e-10&&point.y>0)
  view.zoom(2,false)
  assert.ok(Math.abs(orbit.getDistance()-1)<1e-10)
  view.pan(12,30)
  view.rotate(6,8)
  const saved=view.save('handPair','both')
  const matrix=camera.matrixWorld.clone()
  view.restore(original)
  assert.deepEqual(camera.up.toArray(),[0,1,0])
  const legacy=view.save('full','both')
  assert.equal('up' in legacy||'depth' in legacy||'gate' in legacy,false)
  assert.equal(saved.depth,closeup.depth)
  assert.equal(saved.gate,closeup.gate)
  assert.deepEqual(saved.up,closeup.up)
  view.restore(JSON.parse(JSON.stringify(saved)))
  assert.ok(camera.matrixWorld.elements.every((v,i)=>Math.abs(v-matrix.elements[i])<1e-10))
})

test('selecting a standard view or focus clears the close-up framing',t=>{
  const {view,camera,stage}=setup(t)
  // Even an unrolled depth crop must let the user reselect Front.
  view.restore({...original,depth:.12})
  assert.equal(view.name(),'Custom')
  view.orient('front',false)
  assert.equal(stage.cropDepth,0)
  for(const reset of [()=>view.orient('front',false),()=>view.focus('full','front',false),()=>view.detail([[0,1,0]])]){
    view.restore(closeup)
    assert.equal(stage.cropDepth,closeup.depth)
    reset()
    assert.deepEqual(camera.up.toArray(),[0,1,0])
    assert.equal(stage.cropDepth,0)
    assert.equal(stage.cropGate,0)
    assert.equal(view.name(),'Front')
  }
})

test('refocusing a changed pose finds both new wrists even when editing one side',t=>{
  const {view,camera,orbit,stage}=setup(t)
  stage.figure.body.jointNames=['hand_l','hand_r']
  stage.model.joints=[.41,1.13,.15,-.35,.72,.1]
  view.restore(closeup)
  view.focus('handPair','front',false,'right')
  assert.ok(orbit.target.distanceTo(new Vector3(.03,.925,.125))<1e-10)
  for(const i of [0,3]){
    const p=new Vector3().fromArray(stage.model.joints,i).project(camera)
    assert.ok(Math.max(Math.abs(p.x),Math.abs(p.y),Math.abs(p.z))<1)
  }
  const saved=view.save('handPair','right')
  assert.equal(saved.depth,undefined)
  assert.equal(saved.up,undefined)
})

test('skin macro aims at the cheek without carrying over a rolled depth crop',t=>{
  const {view,camera,orbit,stage}=setup(t)
  const point=new Float32BufferAttribute([.03,1.55,.1],3)
  stage.figure.body.anchor=point.array
  stage.figure.geometry.attributes={position:point,normal:new Float32BufferAttribute([0,0,1],3)}
  view.restore(closeup)
  inspectCheek(stage,view)
  assert.deepEqual(camera.up.toArray(),[0,1,0])
  assert.equal(stage.cropDepth,0)
  assert.ok(orbit.target.distanceTo(new Vector3().fromArray(point.array))<1e-10)
  assert.ok(Math.abs(orbit.getDistance()-Math.max(.17,.14/camera.aspect))<1e-10)
})
