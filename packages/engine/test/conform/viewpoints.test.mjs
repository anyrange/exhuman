import test from 'node:test'
import assert from 'node:assert/strict'
import {Vector3,OrthographicCamera,Matrix4} from 'three'
import {cameraSummary,exampleMarkers,captureView,loadViews,moveViews,saveViews,placeMark,targetPixel,viewCamera,viewportRect,viewPoints} from '../../src/conform/viewpoints.js'
import {projectScanPoint,packViews} from '../../src/conform/custom/camera.js'
import {customFaceLandmarks,customKeypoints} from '../../src/conform/custom/presets.js'
const snap=()=>{
  const c=new OrthographicCamera(-150,150,110,-110,1,6000)
  c.position.set(120,220,380);c.lookAt(5,75,0);c.zoom=1.31;c.updateProjectionMatrix()
  return captureView(c,1250,920)
}
function close(a,b){assert.ok(a.length===b.length&&a.every((x,i)=>Math.abs(x-b[i])<1e-9),a+' vs '+b)}
test('View pixels survive unit conversion, axis rotation, offset, viewport resize and JSON reload',()=>{
 const view=snap(),v=new Vector3(6,119,-13)
 const base=projectScanPoint(view,v.toArray())
 const m=new Matrix4().makeRotationY(Math.PI/2).multiply(new Matrix4().makeScale(.07,.07,.07)).setPosition(20,14,42)
 const [rebased]=moveViews([view],new Matrix4(),m)
 const next=v.clone().applyMatrix4(m)
 close(projectScanPoint(rebased,next.toArray()).position,base.position)
 close(next.clone().project(viewCamera(rebased)).toArray().slice(0,2),base.screenPosition)
 const json=JSON.stringify(saveViews({viewports:[rebased],target:{matrix:m,variant:'combined'}}))
 const legacy=json.replace('humanoit.views/1','ultrahuman.views/1')
 assert.notEqual(legacy,json)
 assert.deepEqual(loadViews(legacy,{matrix:m,variant:'combined'}),loadViews(json,{matrix:m,variant:'combined'}))
 const [original]=loadViews(json,{matrix:new Matrix4(),variant:'combined'})
 close(projectScanPoint(original,v.toArray()).position,base.position)
 for(const [w,h] of [[320,768],[1600,440]]){
   const r=viewportRect(original,w,h)
   close([r.x*2+r.width,r.y*2+r.height],[w,h])
   close([r.width/r.height],[view.width/view.height])
 }
})
test('Pixel and NDC points stay independent per camera and per target type',()=>{
 const a=snap(),b=snap()
 const eye=customFaceLandmarks[0].index
 const p=customKeypoints.at(-1).index
 for(const view of [a,b]){
   placeMark(view,'face',eye,[45,81])
   placeMark(view,'joint',12,[36,80])
   placeMark(view,'surface',p,[42,42])
 }
 placeMark(b,'face',eye,[57,91])
 placeMark(b,'joint',12,null)
 close(targetPixel(a,a.constraints[0]),[36,80]);close(targetPixel(a,a.landmarks[0]),[45,81])
 assert.deepEqual(cameraSummary([a,b]),{faces:2,curves:0,unique:1,joints:1,surfaces:2,all:5})
 const views=loadViews(saveViews({viewports:[a,b],target:{matrix:new Matrix4(),variant:'combined'}}),{variant:'combined',matrix:new Matrix4()})
 const counts=packViews(views)
 assert.equal(counts.points,2);assert.equal(counts.joints,1);assert.equal(counts.vertices,2)
 placeMark(b,'face',eye,[57,91],{confidence:0})
 assert.equal(cameraSummary([a,b]).faces,1)
})
test('Reject wrong layout, broken matrices, duplicate marks and out-of-bounds positions',()=>{
 const v=snap(),target={matrix:new Matrix4(),variant:'head'}
 placeMark(v,'face',customFaceLandmarks[0].index,[121,222])
 const fixture=()=>structuredClone(saveViews({viewports:[v],target}))
 for(const corrupt of [p=>p.variant='body',p=>p.matrix[3]=NaN,p=>p.viewports[0].matrixWorld.fill(0),
   p=>p.viewports[0].landmarks.push(v.landmarks[0]),p=>p.viewports[0].landmarks[0].position[1]=-4]){
    const p=fixture();corrupt(p);assert.throws(()=>loadViews(p,target))
 }
 const labels=viewPoints({},'face','head')
 assert.equal(new Set(labels.map(v=>v.label)).size,28)
 assert.equal(exampleMarkers(v,target,new Float32Array(24049*3)).length,16)
})
