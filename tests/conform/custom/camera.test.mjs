import {test,before,after} from 'node:test'
import assert from 'node:assert/strict'
import {Matrix4,OrthographicCamera,PerspectiveCamera,Vector3} from 'three'
import {rig} from '../../../scripts/qa/shape.mjs'
import {cameraForScan,projectScanPoint,fitCustom,releaseCustomFit,refineCustom,alignCustomHead} from '../../../src/conform/custom/index.js'
import {packViews} from '../../../src/conform/custom/camera.js'
import {prepareFit} from '../../../src/conform/custom/config.js'
import {bodyViews,headView,contourView} from '../../../scripts/conform/custom/camera-fixture.mjs'
import {synthetic,knownError} from '../../../scripts/conform/custom/fixture.mjs'

let b
before(async()=>{b=await rig()})
after(async()=>{if(b)await releaseCustomFit(b)})

test('projection agrees with Three.js in metres with a detached camera and model transform',()=>{
  for(const c of [new PerspectiveCamera(52,1.5,0.01,100),new OrthographicCamera(-1.5,1.5,1,-1,0.01,100)]){
    c.position.set(0.41,2.3,4.1)
    c.lookAt(0,1.5,0)
    const matrixWorld=new Matrix4().makeRotationY(0.2).setPosition(0.17,-0.25,0.9)
    const v=cameraForScan(c,1500,1000,{matrixWorld,unitsPerCm:0.01})
    const p=[2,154,16]
    const ref=new Vector3(...p).multiplyScalar(0.01).applyMatrix4(matrixWorld).project(c)
    const point=projectScanPoint(v,p)
    assert.ok(Math.abs(ref.x-point.screenPosition[0])+Math.abs(ref.y-point.screenPosition[1])+Math.abs(ref.z-point.depth)<1e-12)
    assert.ok(Math.abs(point.position[0]-(ref.x+1)*750)+Math.abs(point.position[1]-(1-ref.y)*500)<1e-9)
    assert.throws(()=>packViews([{...v,landmarks:[{index:0,position:[1,2]},{index:0,position:[1,2]}]}]),/Duplicate/)
    assert.throws(()=>packViews([{...v,constraints:[{index:342,isJoint:true,screenPosition:[0,0]}]}]),/index/)
    assert.throws(()=>packViews([{...v,constraints:[{index:0,screenPosition:[22,100]}]}]),/normalized/)
    assert.throws(()=>packViews([{...v,projectionMatrix:[1,2,3]}]),/matrix/)
    assert.throws(()=>packViews([{...v,landmarks:[{index:0,position:[1,2],confidence:1.2}]}]),/confidence/)
  }
})

test('two views constrain vertices and posed joints independently from ICP',async()=>{
  const s=synthetic(b),viewports=bodyViews(b,s),cameraSettings={joint2D:1}
  const cfg=prepareFit(b,s.positions,s.triangles,{viewports,cameraSettings})
  assert.ok(cfg.stages.some(st=>st.kind===0))
  for(const st of cfg.stages.filter(st=>st.kind===0))assert.deepEqual([...st.camera.slice(0,3)],[1,1,0])
  const f=await fitCustom(b,s.positions,s.triangles,{viewports,cameraSettings,autoSolve:false,align:true,refine:false,settings:{iterations:8,icp:0,icpEnd:0}})
  const d=f.diagnostics.camera
  let n=0,sum=0
  for(const v of viewports)for(const {index,isJoint,screenPosition:[x,y]} of v.constraints){
    const p=(isJoint?f.posedJointsCm:f.reconstructedPositionsCm).subarray(3*index,3*index+3)
    const [u,w]=projectScanPoint(v,p).screenPosition
    sum+=(x-u)**2+(y-w)**2
    n++
  }
  assert.equal(f.posedJointsCm.length,1026)
  assert.equal(n,d.reconstructed.projected)
  assert.ok(Math.abs(d.reconstructed.rmsNdc-Math.sqrt(sum/n))<1e-6)
  assert.ok(d.reconstructed.rmsNdc<d.initial.rmsNdc*.25)
  assert.ok(f.diagnostics.reconstructed.rmsMm<f.diagnostics.initial.rmsMm*.5)
})

for(const ortho of [true,false]){
  test((ortho?'orthographic':'perspective')+' landmark rays recover a tilted synthetic head with no manual 3D pins',async()=>{
    const s=synthetic(b,{kind:'head',step:.2,faceShape:1,tilt:true})
    const v=headView(s,ortho),viewports=[v]
    const a=await alignCustomHead(b,[],{viewports,positionsCm:s.positions,triangles:s.triangles})
    assert.equal(a.rayHits,14)
    let first
    const f=await fitCustom(b,s.positions,s.triangles,{variant:'head',viewports,preview:true,onProgress(e){if(e.stage==='Align')first=e.positionsCm}})
    assert.deepEqual(a.positionsCm,first)
    assert.equal(f.diagnostics.camera.rayHits,14)
    assert.equal(f.diagnostics.keypoints,0)
    assert.ok(f.diagnostics.camera.reconstructed.rmsPixels<0.85)
    assert.ok(knownError(f.reconstructedPositionsCm.subarray(0,72147),s.truth).rmsMm<1)
    const g=await refineCustom(b,s.positions,s.triangles,f,{viewports,refinement:{landmark2D:.5,iterations:3}})
    assert.equal(g.diagnostics.faceRetained,true)
    assert.ok(g.diagnostics.camera.reconstructed.rmsPixels<.85)
  })
}

test('contour alignment and dynamic normal residuals use all twelve matched head paths',async()=>{
  const s=synthetic(b,{kind:'head',step:.2,faceShape:1,tilt:true}),view=contourView(s)
  const {curveRows,curveRays}=packViews([view],true)
  assert.equal(curveRows,292)
  assert.equal(curveRays,292)
  const f=await fitCustom(b,s.positions,s.triangles,{variant:'head',viewports:[view]})
  const {initial,reconstructed,curves,rayHits}=f.diagnostics.camera
  assert.equal(curves,12)
  assert.equal(rayHits,306)
  assert.ok(reconstructed.curveSamples>250)
  assert.ok(reconstructed.curveRmsPixels<.85&&reconstructed.curveRmsPixels<initial.curveRmsPixels*.3)
  assert.ok(f.diagnostics.reconstructed.rmsMm<.25)
  const g=await refineCustom(b,s.positions,s.triangles,f,{viewports:[view],refinement:{landmark2D:.5,iterations:2}})
  assert.ok(g.diagnostics.faceRetained&&g.diagnostics.camera.reconstructed.curveRmsPixels<.85)
  const a=await alignCustomHead(b,[],{viewports:[{...view,alignCurves:false}],positionsCm:s.positions,triangles:s.triangles})
  assert.equal(a.rayHits,14)
  const c=await alignCustomHead(b,[],{viewports:[{...view,landmarks:[]}],positionsCm:s.positions,triangles:s.triangles})
  assert.equal(c.rayHits,292)
  const curve=view.curves[0]
  const pack=(curves,extra={})=>packViews([{...view,curves,...extra}])
  assert.throws(()=>pack([curve,curve]),/Duplicate/)
  assert.throws(()=>pack([{...curve,points:[[1,1],[1,1]]}]),/distinct/)
  assert.throws(()=>pack([{...curve,confidences:[1]}]),/confidence/)
  assert.throws(()=>pack([curve],{curveResampling:20}),/resampling/)
  assert.equal(pack([{...curve,confidence:0}]).curveRows,0)
})
