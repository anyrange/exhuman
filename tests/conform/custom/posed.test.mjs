import {test,before,after} from 'node:test'
import assert from 'node:assert/strict'
import {Quaternion,Matrix3,Vector3} from 'three'
import {rig} from '../../../scripts/qa/shape.mjs'
import {articulated} from '../../../scripts/conform/custom/posed-fixture.mjs'
import {knownError} from '../../../scripts/conform/custom/fixture.mjs'
import {fitCustom,releaseCustomFit,exportPosedBodyDNA} from '../../../src/conform/custom/index.js'
import {compatiblePosedRBF} from '../../../src/conform/custom/posed-rbf.js'
import {assembly} from '../../../src/dna/archive.js'
import {directory,descriptor,equalBytes,Reader} from '../../../src/dna/format.js'
import {readDefinition} from '../../../src/dna/rig.js'
import {readGeometry} from '../../../src/dna/geometry.js'
import {readPosedBehavior} from '../../../src/dna/posed-rig.js'
import {createCorrectives} from '../../../src/posing/correctives.js'

let b,fit,table,source,extension
before(async()=>{
  b=await rig()
  const s=await articulated(b)
  fit=await fitCustom(b,s.positions,s.triangles,s.options)
  table=await assembly()
  source=directory(await exportPosedBodyDNA(b,fit,'Reach')).layers
  extension=directory(await exportPosedBodyDNA(b,fit,'Reach',{compensate:true})).layers
})
after(async()=>{if(b)await releaseCustomFit(b)})

test('the capture preserves solved world translation, linear maps and rotations including non-uniform scale',()=>{
  assert.equal(fit.posedPositionsCm,fit.reconstructedPositionsCm)
  assert.equal(fit.posedJointsCm.length,342*3)
  assert.equal(fit.posedRotations.length,342*4)
  assert.equal(fit.posedLinear.length,342*9)
  assert.ok(fit.diagnostics.reconstructed.rmsMm<1)
  const arm=b.jointNames.indexOf('upperarm_r')
  assert.ok(new Quaternion().fromArray(fit.posedRotations,arm*4).angleTo(new Quaternion().fromArray(b.jointRotation,arm*4))>1)
  let maxDelta=0,scale=0
  for(let j=0;j<342;j++){
    const q=new Quaternion().fromArray(fit.posedRotations,4*j)
    assert.ok(Math.abs(q.length()-1)<1e-5)
    const p=b.parents[j]
    if(p<0)continue
    const child=new Vector3().fromArray(fit.posedDefinition,3*j)
    child.applyMatrix3(new Matrix3().fromArray(fit.posedLinear,9*p))
    child.add(new Vector3().fromArray(fit.posedJointsCm,3*p))
    maxDelta=Math.max(maxDelta,child.distanceTo(new Vector3().fromArray(fit.posedJointsCm,3*j)))
    for(let k=0;k<3;k++)scale=Math.max(scale,Math.abs(fit.posedLocalScales[3*j+k]-1))
  }
  assert.ok(scale>.1&&maxDelta<.0001)
})
test('native posed file writes ungrounded scan positions, four complete LODs and the original local Euler branch',()=>{
  assert.equal(descriptor(source.get('desc').payload).name,'Reach')
  for(const key of ['desc','geom','rbfb','rbfe','mlbh','jbmd','twsw'])
    assert.ok(equalBytes(source.get(key).payload,extension.get(key).payload))
  for(const key of ['rbfe','mlbh','jbmd','twsw'])assert.ok(equalBytes(source.get(key).payload,table[key]))
  const meshes=readGeometry(source.get('geom').payload,table,'combined',false)
  assert.deepEqual(meshes.map(m=>m.positions.length/3),[54412,13575,4597,1239])
  assert.ok(knownError(meshes[0].positions,fit.posedPositionsCm).maxMm<.001)
  const definition=source.get('defn').payload
  const raw=new Reader(definition.subarray(-6*(4+342*4)))
  assert.deepEqual(raw.xyz(342),fit.posedDefinition.slice(0,342*3))
  assert.deepEqual(raw.xyz(342),fit.posedDefinition.slice(342*3))
  const file=readDefinition(b,definition,table,null)
  assert.ok(knownError(file.restJoints.map(v=>v*100),fit.posedJointsCm).maxMm<.002)
})
test('only a consistent shifted basis for every driver passes the RBF compatibility guard',()=>{
  const rbfb=source.get('rbfb').payload
  assert.ok(!equalBytes(rbfb,table.rbfb)&&compatiblePosedRBF(rbfb,table.rbfb))
  const data=readPosedBehavior(source,table)
  assert.equal(data.drivers.length,72)
  const flattened=Float32Array.from(data.drivers.flatMap(row=>Array.from(row.at(-1))))
  assert.deepEqual(flattened,fit.posedTargets)
  const broken=rbfb.slice()
  broken[broken.length-1]^=1
  assert.equal(compatiblePosedRBF(broken,table.rbfb),false)
  const r=new Reader(rbfb)
  const skip=()=>r.take(r.u32()*2)
  skip()
  const n=r.u32()
  for(let i=0;i<n;i++)skip()
  r.expect(72)
  r.u32();r.take(r.u32());skip();skip();r.u32()
  const modified=rbfb.slice()
  modified.set(rbfb.subarray(r.p,r.p+16),r.p+16)
  assert.equal(compatiblePosedRBF(modified,table.rbfb),false)
  assert.equal(compatiblePosedRBF(rbfb.subarray(1),table.rbfb),false)
})
test('optional compensation removes translated and rotated rest corrections after the shifted drivers are evaluated',()=>{
  function drift(layers){
    const driver=createCorrectives(readPosedBehavior(layers,table))
    const d=new Float64Array(342*9),q=Array.from({length:342},()=>new Quaternion())
    driver.evaluate(d,q)
    return {millimetres:1000*Math.max(...d.map((x,i)=>i%9<3?Math.abs(x):0)),
      degrees:180/Math.PI*Math.max(...q.map(v=>v.normalize().angleTo(new Quaternion())))}
  }
  const base=drift(source),compensated=drift(extension)
  assert.ok(base.millimetres>1&&base.degrees>.4,JSON.stringify(base))
  assert.ok(compensated.millimetres<.0001&&compensated.degrees<.0001)
  const file=readDefinition(b,extension.get('defn').payload,table,null)
  for(let j=0;j<342;j++){
    const q=new Quaternion().fromArray(file.restRotations,j*4).normalize()
    assert.ok(q.angleTo(new Quaternion().fromArray(fit.posedRotations,j*4).normalize())<1e-6)
  }
})
test('export rejects an isolated head and incomplete or invalid solver snapshots',async()=>{
  await assert.rejects(exportPosedBodyDNA(b,{...fit,variant:'head'}),/complete scan/)
  await assert.rejects(exportPosedBodyDNA(b,{...fit,posedTargets:null}),/posed targets/)
  await assert.rejects(exportPosedBodyDNA(b,{...fit,posedActivations:new Float32Array(215).fill(NaN)}),/posed activations/)
})
