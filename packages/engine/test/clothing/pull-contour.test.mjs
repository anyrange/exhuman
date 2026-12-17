import test from 'node:test'
import assert from 'node:assert/strict'
import {BufferGeometry,Float32BufferAttribute,Mesh,OrthographicCamera,PerspectiveCamera,PlaneGeometry} from 'three'
import {bindPullContour} from '../../src/clothing/pull-contour.js'
import {createGarmentMaterial,garmentUniforms} from '../../src/clothing/shader.js'

function probe(t,geometry){
  const material=createGarmentMaterial({shader:'hosiery',knitVersion:2},{type:'stocking',region:'leg'})
  const mesh=new Mesh(geometry,[material])
  const count=geometry.attributes.position.count,position=geometry.attributes.position.array
  const ids=Uint32Array.from({length:count},(_,i)=>i)
  const shell={geometry,count,baseVertex:ids,restFaces:geometry.index.array.slice(),attrs:{position}}
  const grip={ids,weights:new Float32Array(count).fill(1)}
  const renderer={getCurrentViewport:v=>v.set(120,15,800,400)}
  const before=mesh.onBeforeRender
  const bind=lift=>bindPullContour(mesh,shell,lift?[{grip,lift}]:[],garmentUniforms)
  const draw=camera=>{
    camera.updateMatrixWorld()
    mesh.updateMatrixWorld()
    mesh.onBeforeRender(renderer,null,camera)
  }
  t.after(()=>{bind(0);material.dispose();geometry.dispose()})
  return {mesh,bind,draw,before,grip,u:garmentUniforms(material)}
}

test('the projected outline simplifies straight edges, follows transforms and clears on release',t=>{
  const {mesh,bind,draw,before,grip,u}=probe(t,new PlaneGeometry(1,1,12,12))
  const camera=new OrthographicCamera(-2,2,1,-1,.1,20)
  camera.position.z=3
  bind(.0075)
  draw(camera)
  assert.equal(u.g_pullCount.value,4)
  assert.equal(u.g_pullFade.value,.5)
  assert.deepEqual(u.g_pullViewport.value.toArray(),[120,15,800,400])
  assert.deepEqual(u.g_pullRect.value.toArray(),[.75,.25,1.25,.75])
  mesh.position.x=.5
  draw(camera)
  assert.deepEqual(u.g_pullRect.value.toArray(),[1,.25,1.5,.75])
  camera.position.x=.5
  draw(camera)
  assert.deepEqual(u.g_pullRect.value.toArray(),[.75,.25,1.25,.75])
  grip.weights.fill(.001)
  bind(.02)
  draw(camera)
  assert.equal(u.g_pullCount.value,0)
  bind(0)
  assert.equal(mesh.onBeforeRender,before)
  assert.equal(u.g_pullFade.value,0)
})

test('an occluded rear patch cannot paint a second contour onto a nearer sheet',t=>{
  const g=new BufferGeometry()
  g.setAttribute('position',new Float32BufferAttribute([
    -1,-1,0,1,-1,0,1,1,0,-1,1,0,
    -.5,-.5,-.2,.5,-.5,-.2,.5,.5,-.2,-.5,.5,-.2
  ],3))
  g.setIndex([0,1,2,0,2,3,4,5,6,4,6,7])
  const {bind,draw,u}=probe(t,g)
  const camera=new PerspectiveCamera(60,2,.1,20)
  camera.position.z=3
  bind(.02)
  draw(camera)
  assert.equal(u.g_pullCount.value,4)
  const front=u.g_pullRect.value.x
  g.index.array.fill(0,0,6)
  bind(.02)
  draw(camera)
  assert.equal(u.g_pullCount.value,4)
  assert.ok(u.g_pullRect.value.x>front)
  camera.position.z=-.3
  draw(camera)
  assert.equal(u.g_pullCount.value,0)
})

test('separate silhouette islands respect the uniform segment budget',t=>{
  const g=new BufferGeometry(),xyz=[]
  for(let row=0;row<5;row++)for(let col=0;col<5;col++){
    const x=.35*col-.8,y=.35*row-.8
    xyz.push(x,y,0,x+.2,y,0,x,y+.2,0)
  }
  g.setAttribute('position',new Float32BufferAttribute(xyz,3))
  g.setIndex(Array.from({length:xyz.length/3},(_,i)=>i))
  const {bind,draw,u}=probe(t,g)
  const camera=new OrthographicCamera(-2,2,1,-1,.1,20)
  camera.position.z=3
  bind(.02)
  draw(camera)
  assert.equal(u.g_pullCount.value,64)
  assert.ok(u.g_pullEdges.value.every(Number.isFinite))
})
