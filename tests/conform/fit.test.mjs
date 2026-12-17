import test,{before,after} from 'node:test'
import assert from 'node:assert/strict'
import {Quaternion,Euler,Vector3} from 'three'
import {rig} from '../../scripts/qa/shape.mjs'
import {assembly} from '../../src/dna/archive.js'
import {calculate,project} from '../../src/app/models.js'
import {fitTemplate,releaseTemplateFit} from '../../src/conform/fit.js'

let b,bodyIds
const cm=p=>Float32Array.from(p,v=>v*100)
const close=(x,y,eps)=>assert.ok(Math.abs(x-y)<=eps,x+' did not match '+y+' within '+eps)
const mapped=(p,ids)=>Float32Array.from({length:ids.length*3},(_,i)=>p[3*ids[(i/3)|0]+i%3])
before(async()=>{
  b=await rig()
  bodyIds=(await assembly()).bodyIndex0
})
after(async()=>releaseTemplateFit(b))

test('template fit recovers pre-scale root translation and absolute scale',async()=>{
  const shift=[2.375,-1.4,3.64],scale=.932
  const p=Float32Array.from(b.base,(x,i)=>(x+shift[i%3])*scale),snapshot=p.slice()
  const r=await fitTemplate(b,p,{fitPose:false})
  assert.deepEqual(snapshot,p)
  assert.ok(Array.isArray(r.prior)&&r.prior.length===288)
  assert.ok(r.raw instanceof Float32Array&&r.raw.length===429)
  assert.equal(r.gui.length,580)
  assert.equal(r.diagnostics.poseDrivers,0)
  assert.equal(r.diagnostics.keypoints,54412)
  assert.equal(r.diagnostics.rbfSolvers,72)
  assert.equal(r.diagnostics.twistSwingSetups,12)
  assert.equal(r.diagnostics.poseRetry,null)
  close(r.diagnostics.keypointWeight,70/54412,1e-9)
  close(r.scale,scale,1e-6)
  shift.forEach((x,i)=>close(r.translationCm[i],x,.0001))
  assert.ok(r.diagnostics.rmsMm<.001)
  assert.ok(r.diagnostics.neutral.maxMm<.002)
  assert.ok(Math.max(...r.raw.map(Math.abs))<.0001)
})

test('local correspondence, retained detail and mesh-derived hands and feet',async()=>{
  const legacy=calculate(b,project('asian'))
  // Translate the extremities with their joints to create a known residual.
  const p=cm(legacy.restPositions),target=cm(legacy.restJoints)
  for(const side of ['l','r']){
    for(const limb of ['hand','foot']){
      const root=b.jointNames.indexOf(limb+'_'+side)
      const shift=side==='l'?1.5:-1.5
      const branch=new Set([root])
      for(let i=0;i<b.jointNames.length;i++){
        if(branch.has(b.parents[i]))branch.add(i)
        if(branch.has(i))target[i*3]+=shift
      }
      const {offsets,weights,jointIds}=legacy.skin
      for(let i=0;i<p.length/3;i++){
        for(let j=offsets[i];j<offsets[i+1];j++)if(branch.has(jointIds[j]))p[3*i]+=shift*weights[j]
      }
    }
  }
  const r=await fitTemplate(b,p,{estimateJoints:true,fitPose:false})
  assert.ok(r.diagnostics.rmsMm<7)
  assert.ok(r.diagnostics.reconstructed.maxMm<.001)
  assert.ok(r.diagnostics.neutral.maxMm<.001)
  assert.ok(r.jointDeltasCm.length===1026&&r.restRotations.length===1368)
  const selected=new Set(['hand_l','hand_r','foot_l','foot_r'])
  let before=0,after=0
  for(let j=0;j<b.jointNames.length;++j){
    const name=b.jointNames[j]
    if(selected.has(name)||selected.has(b.jointNames[b.parents[j]])){
      selected.add(name)
      for(let i=3*j;i<3*j+3;++i){
        before+=(target[i]-r.fittedJointsCm[i])**2
        after+=(target[i]-r.restJointsCm[i])**2
      }
    }
    close(new Quaternion().fromArray(r.restRotations,4*j).length(),1,2e-6)
  }
  assert.equal(selected.size,244)
  assert.ok(after<before*.25)
  const exact=await fitTemplate(b,p,{fitPose:false,jointsCm:target,mask:true})
  assert.equal(exact.diagnostics.keypoints,4597)
  assert.ok(exact.diagnostics.joints.after.maxMm<.0005)
})

test('missing face points are excluded, body seam pinned, and full permutation is lossless',async()=>{
  const file=calculate(b,project('asian')),p=cm(file.restPositions)
  const ids=Uint32Array.from(bodyIds).reverse()
  const d=await fitTemplate(b,mapped(p,ids),{ids})
  assert.equal(d.diagnostics.keypoints,30455)
  assert.equal(d.diagnostics.neckSeam,true)
  assert.equal(d.diagnostics.poseDrivers,121)
  assert.ok(d.diagnostics.reconstructed.maxMm<.002)
  const observed=new Set(ids)
  let diffused=0
  for(let i=0;i<p.length;++i){
    const marked=observed.has(Math.floor(i/3))
    if(marked)assert.equal(d.seamDeltasCm[i],0)
    else{
      assert.equal(d.vertexDeltasCm[i],0)
      if(Math.abs(d.seamDeltasCm[i])>.0001)++diffused
    }
  }
  assert.ok(diffused>300)
  const permutation=Int32Array.from({length:b.vertexCount},(_,i)=>b.vertexCount-1-i)
  const a=await fitTemplate(b,mapped(p,permutation),{ids:permutation,mask:true})
  const c=await fitTemplate(b,p,{mask:true})
  assert.deepEqual(a.gui,c.gui)
  assert.equal(a.diagnostics.neckSeam,false)
  assert.ok(a.diagnostics.reconstructed.maxMm<.002)
})

test('optional world and local orientation input lock identical three-axis drivers',async()=>{
  const hand=b.jointNames.indexOf('hand_l')
  const q=b.jointRotation.slice()
  const angle=.164
  const world=new Quaternion().fromArray(q,4*hand)
  world.multiply(new Quaternion().setFromAxisAngle(new Vector3(1,0,0),angle)).toArray(q,4*hand)
  const local=new Float32Array(3*342)
  for(let j=0;j<342;++j){
    const s=new Quaternion().fromArray(q,4*j).normalize()
    if(j)s.premultiply(new Quaternion().fromArray(q,4*b.parents[j]).normalize().conjugate())
    const v=new Euler().setFromQuaternion(s,'ZYX')
    local.set([v.x,v.y,v.z],j*3)
  }
  for(const o of [{jointRotations:q},{jointRotationsRad:local}]){
    const r=await fitTemplate(b,b.base,{...o,mask:true})
    assert.equal(r.diagnostics.rotationsSupplied,true)
    assert.equal(r.diagnostics.poseDrivers,0)
    close(r.pose['pose_driver_hand_l.rx'],angle,1e-5)
    assert.equal(r.pose['pose_driver_index_01_l.rz'],0)
    assert.ok(r.diagnostics.reconstructed.maxMm<.002)
  }
})

test('severe overhead pose uses the volume-seeded second start',async()=>{
  const sample=b.evaluate({},'reach',{reference:true,dynamicSkin:false,clearance:false})
  const p=cm(sample.positions)
  const native=await fitTemplate(b,p,{mask:true,robustPose:false})
  const r=await fitTemplate(b,p,{mask:true})
  assert.ok(r.diagnostics.poseRetry?.accepted)
  close(native.diagnostics.rmsMm,r.diagnostics.poseRetry.initialRmsMm,1e-6)
  assert.ok(r.diagnostics.rmsMm<2)
  assert.ok(r.diagnostics.reconstructed.maxMm<.002)
  assert.ok(r.diagnostics.rmsMm<native.diagnostics.rmsMm*.1)
})

test('invalid maps, coordinates, orientations and cancellation fail before solving',async()=>{
  const p=b.base.slice(0,15)
  await assert.rejects(fitTemplate(b,p),/vertex ids/)
  await assert.rejects(fitTemplate(b,p,{ids:[1,2,3,4,4]}),/Duplicate/)
  await assert.rejects(fitTemplate(b,p,{ids:[1,2,3,4,54412]}),/out-of-range/)
  await assert.rejects(fitTemplate(b,p,{ids:[1,2,3,4]}),/welded/)
  p[0]=Infinity
  await assert.rejects(fitTemplate(b,p,{ids:[1,2,3,4,5]}),/finite/)
  await assert.rejects(fitTemplate(b,b.base,{jointRotations:new Float32Array(342*4)}),/rotation/)
  await assert.rejects(fitTemplate(b,b.base,{signal:AbortSignal.abort()}),{name:'AbortError'})
})
