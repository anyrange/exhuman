import {test,after} from 'node:test'
import assert from 'node:assert/strict'
import {rig} from '../../../scripts/qa/shape.mjs'
import {alignCustom,fitCustom,refineCustom,customKeypoints,customDefaults,releaseCustomFit} from '../../../src/conform/custom/index.js'
import {prepareFit} from '../../../src/conform/custom/config.js'
import {prepareSurface} from '../../../src/conform/custom/runtime.js'
import {maskNames,faceVertexCount} from '../../../src/conform/custom/presets.js'
import {synthetic,knownError} from '../../../scripts/conform/custom/fixture.mjs'

const b=await rig(),full=synthetic(b),body=synthetic(b,{kind:'body'})
after(async()=>releaseCustomFit(b))
test('the pinned preset table and automatic region masks are intact',()=>{
  assert.equal(customKeypoints.length,102)
  assert.equal(new Set(customKeypoints.map(k=>k.index)).size,102)
  assert.deepEqual(customKeypoints[59],{index:5740,name:'P60',label:'Left Shoulder',region:'body'})
  assert.equal(customKeypoints.filter(p=>p.region==='body').length,43)
  assert.equal(faceVertexCount,24049)
  const cfg=prepareFit(b,body.positions,body.triangles,{variant:'body'})
  assert.deepEqual(cfg.stages.map(s=>s.name),['BODY','finger_foot','Refine','AdaptNeck'])
  assert.deepEqual(cfg.stages.map(s=>maskNames[s.mask]),['body_only_no_finger_toes','hands_feet','body_only',undefined])
  const [main,digits]=cfg.stages
  assert.equal(main.values[0],13);assert.equal(main.values[2],0)
  assert.equal(digits.values[0],7);assert.equal(digits.values[2],1)
  assert.equal(main.values.slice(28).reduce((a,x)=>a+x,0),409)
  assert.equal(digits.values.slice(28).reduce((a,x)=>a+x,0),200)
  assert.equal(customDefaults.iterations,13)
})
test('world alignment uses minimum Y and box centres for both mesh slots',()=>{
  const shift=[4.65,12.3,-8.4],scale=1.12
  const t=synthetic(b,{step:0,offset:0,shift,scale})
  const a=alignCustom(b,t.positions)
  assert.ok(Math.abs(a.scale-scale)<1e-6)
  assert.ok(a.translationCm.every((x,i)=>Math.abs(x-shift[i])<3e-5))
  assert.ok(knownError(t.truth,a.positionsCm).maxMm<0.001)
  const h=synthetic(b,{kind:'head',step:0,offset:0,shift,scale})
  const c=synthetic(b,{kind:'body',step:0,offset:0,shift,scale})
  const dual=alignCustom(b,c.positions,{variant:'body',head:{positionsCm:h.positions}})
  assert.ok(knownError(t.truth,dual.positionsCm).maxMm<0.001)
})
test('exact corner welding recovers seams but leaves nearby positions distinct',()=>{
  const x={positions:Float32Array.of(0,0,0, 2,0,0, 1,1,0, 0,-0,0, 1,1,0, 0.000001,1,0),
    triangles:Int32Array.of(0,1,2,3,4,5)}
  const y=prepareSurface(x)
  assert.deepEqual([...y.triangles],[0,1,2,0,2,3])
  assert.equal(y.positions.length,12)
  assert.deepEqual([...prepareSurface(x,true,true).triangles],[0,2,1,0,3,2])
  assert.equal(prepareSurface(x,false).positions,x.positions)
})
test('invalid geometry, pins and settings fail before the solver reads them',async()=>{
  const p=Float32Array.of(0,0,0, 1,0,0, 0,1,0),t=[0,1,2],k={index:76,position:[1,2,3]}
  await assert.rejects(fitCustom(b,p,[0,1,3]),/invalid vertex/)
  await assert.rejects(fitCustom(b,p,[0,1,1.5]),/invalid vertex/)
  await assert.rejects(fitCustom(b,p,t,{keypoints:[k,k]}),/Duplicate/)
  await assert.rejects(fitCustom(b,p,t,{keypoints:[{...k,position:[1,2,NaN]}]}),/pin position/)
  await assert.rejects(fitCustom(b,p,t,{variant:'head'}),/combined/)
  await assert.rejects(fitCustom(b,full.positions,full.triangles,{autoSolve:false,settings:{iterations:101}}),/iterations/)
  await assert.rejects(fitCustom(b,full.positions,full.triangles,{jointRotations:new Float32Array(4*342)}),/zero length/)
  await assert.rejects(fitCustom(b,full.positions,full.triangles,{signal:AbortSignal.abort()}),{name:'AbortError'})
  await assert.rejects(fitCustom(b,p,t,{autoSolve:false}),/interior surface/)
})
test('remeshed synthetic scan recovers withheld geometry and pins, with live updates',async()=>{
  let last=null,n=0
  const before=full.positions.slice()
  const f=await fitCustom(b,full.positions,full.triangles,{keypoints:full.keypoints,preview:true,
    onProgress:ev=>{if(ev.positionsCm){last=ev.positionsCm;++n}}})
  const d=f.diagnostics
  assert.equal(f.prior.length,288);assert.equal(f.gui.length,580);assert.equal(f.raw.length,429)
  assert.equal(n,d.iterations);assert.deepEqual(last,f.fittedPositionsCm)
  assert.equal(d.keypoints,43);assert.equal(d.rbfSolvers,72);assert.equal(d.twistSwingSetups,12)
  assert.equal(d.refined,true);assert.equal(d.faceSolved,false)
  assert.deepEqual(d.passes.map(p=>p.stage),['BODY','finger_foot','AdaptNeck','Refine'])
  assert.ok(d.fit.rmsMm<0.9&&d.reconstructed.rmsMm<0.5&&d.initial.rmsMm>9)
  assert.ok(d.reconstructed.pinRmsMm<1.7&&d.initial.pinRmsMm>15)
  assert.ok(knownError(full.truth,f.reconstructedPositionsCm).rmsMm<2.1)
  assert.ok(d.targets[0].vertices!==b.vertexCount)
  assert.ok(d.targets[0].valid<d.targets[0].vertices)
  assert.equal(f.positions[b.contours[0].vertex[0]*3+1],0)
  assert.ok(f.positions.every(Number.isFinite)&&f.centres.every(Number.isFinite))
  assert.deepEqual(before,full.positions)
})
test('body-only refinement, neck smoothing and hand/foot estimate work together',async()=>{
  const f=await fitCustom(b,body.positions,body.triangles,{variant:'body',estimateJoints:true,keypoints:body.keypoints})
  const d=f.diagnostics
  assert.equal(f.variant,'body')
  assert.equal(d.neckSeam,true);assert.equal(d.estimateJoints,true)
  assert.ok(d.reconstructed.rmsMm<0.55&&d.reconstructed.rmsMm<d.fit.rmsMm)
  assert.ok(knownError(body.truth,f.reconstructedPositionsCm,faceVertexCount).rmsMm<2.8)
  assert.ok(f.seamDeltasCm.some(x=>Math.abs(x)>1e-6))
  assert.ok(f.jointDeltasCm.some(x=>Math.abs(x)>1e-6))
  assert.equal(f.rotations.length,1368)
  for(let i=0;i<f.rotations.length;i+=4)assert.ok(Math.abs(Math.hypot(...f.rotations.subarray(i,i+4))-1)<1e-5)
})
test('manual Refine preserves the imported skeleton controls and accepts dihedral weights',async()=>{
  const f=await fitCustom(b,full.positions,full.triangles,{refine:false,jointRotations:b.jointRotation})
  assert.ok(f.gui.subarray(450).every(x=>Math.abs(x)<1e-5))
  assert.equal(f.diagnostics.rotationsSupplied,true)
  const r=await refineCustom(b,full.positions,full.triangles,f,{refinement:{iterations:2,bending:0.001}})
  assert.equal(r.diagnostics.iterations,0)
  assert.deepEqual(r.diagnostics.passes.map(p=>p.stage),['Refine'])
  assert.deepEqual(r.gui,f.gui);assert.deepEqual(r.raw,f.raw)
  assert.ok(r.diagnostics.reconstructed.rmsMm<0.7)
})
test('manual symmetry, pose locks, linear, quadratic and log schedules',async()=>{
  const f=await fitCustom(b,full.positions,full.triangles,{autoSolve:false,align:true,fitPose:false,
    settings:{iterations:5,icpEnd:20,icpCurve:1,icpTolEnd:10,icpTolCurve:2,regGlobalEnd:0.5,regGlobalCurve:3,symmetry:true}})
  assert.equal(f.diagnostics.refined,false)
  assert.ok(f.diagnostics.fit.rmsMm<f.diagnostics.initial.rmsMm*0.4)
  assert.ok(f.gui.subarray(450).every(x=>x===0))
  let pairs=0
  for(let i=0;i<b.rawNames.length;++i){
    const name=b.rawNames[i]
    if(!name.includes('_l_'))continue
    const j=b.rawNames.indexOf(name.replace('_l_','_r_'))
    if(j>=0){assert.equal(f.gui[i],f.gui[j]);pairs++}
  }
  assert.ok(pairs>100)
})
test('pin-only solve uses full weights, no implicit surface correspondence',async()=>{
  const f=await fitCustom(b,full.positions,full.triangles,{autoSolve:false,align:true,keypoints:full.keypoints,
    settings:{iterations:7,icp:0,icpEnd:0,keypoint:12}})
  const d=f.diagnostics
  assert.ok(d.fit.pinRmsMm<d.initial.pinRmsMm*0.1)
  assert.ok(d.passes[0].correspondences.every(n=>n===0))
})
