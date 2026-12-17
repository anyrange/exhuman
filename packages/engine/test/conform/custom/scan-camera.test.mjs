import {test} from 'node:test'
import assert from 'node:assert/strict'
import {PerspectiveCamera,Vector3} from 'three'
import {cameraForScan,packViews,projectScanPoint} from '../../../src/conform/custom/camera.js'
import {scanCamera} from '../../../src/conform/custom/scan-camera.js'

const weights=Float32Array.of(1,1,0,1,1,0,1)
function view(x,y,z){
  const camera=new PerspectiveCamera(50,1.25,.1,500)
  camera.position.set(x,y,z)
  camera.lookAt(0,0,0)
  return cameraForScan(camera,1000,800)
}

test('projective residuals differentiate the homogeneous divide for both axes',()=>{
  const v=view(17,10,35)
  const p=[1,3,5],position=[440,280]
  v.landmarks=[{index:0,position}]
  const cam=scanCamera(null,packViews([v])),rows=[]
  cam.constrain(p,null,weights,0,(i,x,y,z,w,a,b,c)=>rows.push({target:[x,y,z],gradient:[a,b,c]}))
  assert.equal(rows.length,2)
  for(const [axis,{target,gradient}] of rows.entries()){
    const displacement=new Vector3(...target).sub(new Vector3(...p))
    const expected=position[axis]-projectScanPoint(v,p).position[axis]
    assert.ok(Math.abs(displacement.dot(new Vector3(...gradient))-expected)<1e-4)
    for(let i=0;i<3;i++){
      const project=h=>projectScanPoint(v,p.map((x,j)=>x+(i===j?h:0))).position[axis]
      const derivative=(project(1e-4)-project(-1e-4))/2e-4
      assert.ok(Math.abs(gradient[i]-derivative)<1e-5)
    }
  }
})

test('multiple camera views jointly resolve depth and ignore hidden or disabled measurements',()=>{
  const target=[1,2,-3],views=[view(0,0,35),view(35,0,0)]
  for(const v of views){
    const {position}=projectScanPoint(v,target)
    v.landmarks=[{index:0,position},{index:1,position},{index:2,position,confidence:0}]
  }
  const initial=[3,1,-2,50,50,50,2,4,6]
  for(const order of [views,views.slice().reverse()]){
    const cam=scanCamera(null,packViews(order))
    const goal=initial.slice()
    for(let i=0;i<4;i++)cam.correct(goal.slice(),goal,weights,0)
    cam.report(0,goal)
    assert.equal(cam.stats[2],2)
    assert.ok(cam.stats[3]<1e-4)
    assert.ok(new Vector3(...target).distanceTo(new Vector3().fromArray(goal))<1e-5)
    assert.deepEqual(goal.slice(3),initial.slice(3))
  }
})

test('unusable head rays report missing surface matches and singular calibration',()=>{
  const v=view(0,0,35)
  v.landmarks=[0,1,2].map(index=>({index,position:[10+index,10]}))
  const surface={positions:Float32Array.of(0,0,0,1,0,0,0,1,0),triangles:Int32Array.of(0,1,2)}
  const align=()=>scanCamera(null,packViews([v])).align(new Float32Array(0),surface)
  assert.throws(align,/camera rays hit/)
  v.projectionMatrix.fill(0)
  assert.throws(align,/singular/)
})
