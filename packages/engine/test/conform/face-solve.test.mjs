// @needs-assets
import test from 'node:test'
import assert from 'node:assert/strict'
import {Quaternion} from 'three'
import {readHead,HEAD,TEETH,EYE,JOINTS} from '../../src/head/archive.ts'
import {readLibrary} from '../../src/head/library.ts'
import {markerSet} from '../../src/head/landmarks.ts'
import {createIdentity,shapeDelta} from '../../src/head/identity.ts'
import {faceFitMask,readFaceFitModel} from '../../src/conform/face-fit-model.ts'
import {solveFace,creatorFaceModel} from '../../src/conform/face-solve.ts'

const db=await readHead()
readLibrary(db)
const identity=createIdentity(db,markerSet(db))
const parts={joints:JOINTS,head:HEAD,teeth:TEETH,eyeLeft:EYE,eyeRight:EYE}
const rmsMm=(a,b)=>10*Math.sqrt(a.reduce((sum,x,i)=>sum+(x-b[i])**2,0)*3/a.length)

test('the fitting data and editable face have identical region correspondences',async()=>{
  assert.equal(await creatorFaceModel(db),db)
  const model=await readFaceFitModel(),mask=await faceFitMask()
  assert.deepEqual(model.mean,db.mean)
  assert.equal(mask.reduce((n,x)=>n+x,0),22500)
  assert.ok(mask.every((x,i)=>x===Number(model.mask[i]>0)))
  for(const p of model.patches){
    const t=db.patches[p.index]
    assert.equal(p.id,t.id)
    assert.equal(p.modes,t.modes)
    assert.ok(p.ids.every((id,i)=>id===t.ids[i]))
    assert.deepEqual(p.weights,t.weights)
    assert.ok(p.origin.every((x,i)=>Math.abs(x-t.origin[i])<1e-7))
  }
})

test('face solve rejects missing, mis-sized or invalid point arrays',async()=>{
  await assert.rejects(solveFace({teeth:new Float32Array(3*TEETH)}),/Select a head/)
  await assert.rejects(solveFace({head:new Float32Array(3)}),/Invalid head/)
  const head=db.native.slice(0,HEAD*3)
  await assert.rejects(solveFace({head,eyeRight:new Array(EYE*3)}),/Invalid eyeRight/)
  for(const value of [NaN,-Infinity,1000]){
    head[12]=value
    await assert.rejects(solveFace({head}),/Invalid head/)
  }
})

test('the neutral model is a fixed point with only the head selected',async()=>{
  const head=db.mean.slice(3*JOINTS,3*(JOINTS+HEAD))
  const {delta,patches}=await solveFace({head})
  for(const points of Object.values(delta))assert.ok(points.every(x=>x===0))
  for(const row of patches){
    assert.deepEqual(row.slice(0,8),[1,0,0,0,0,0,0,1])
    assert.ok(row.slice(8).every(x=>x===0))
  }
})

// Exercise the same known authored pose with and without observations.
// Expected RMS distances in mm come from fitting this fixture through the
// previous public API. All five meshes are predicted, including missing ones.
for(const [label,keys,expected] of [
  ['complete',['head','teeth','eyeLeft','eyeRight'],[.16382,.15852,.05351,.08092,.08972]],
  ['head only',['head'],[.16327,.15656,.22377,.27711,.31870]],
  ['missing left eye',['head','teeth','eyeRight'],[.16381,.15802,.05348,.27562,.09041]]
]){
  test('fit and reproject an authored face · '+label,async()=>{
    const truth=shapeDelta(db,identity({preset:'iris'}),{})
    const input={}
    let start=3*JOINTS
    for(const [key,n] of Object.entries(parts)){
      if(key==='joints')continue
      if(keys.includes(key))input[key]=Float32Array.from(truth.subarray(start,start+3*n),
        (x,i)=>db.native[start-3*JOINTS+i]+x)
      start+=3*n
    }
    const before=structuredClone(input)
    const {delta,patches}=await solveFace(input)
    assert.deepEqual(input,before)
    assert.equal(patches.length,22)
    assert.equal(new Set(Object.values(delta).map(x=>x.buffer)).size,5)
    const state=patches.map((row,i)=>{
      assert.equal(row.length,8+db.patches[i].modes)
      const quaternion=new Quaternion().fromArray(row,4)
      assert.ok(Math.abs(quaternion.length()-1)<1e-6)
      return {scale:row[0],translation:row.slice(1,4),quaternion,weights:row.slice(8),details:[]}
    })
    const projection=shapeDelta(db,state,{})
    let offset=0
    for(const [i,[key,count]] of Object.entries(parts).entries()){
      assert.ok(delta[key] instanceof Float32Array)
      assert.equal(delta[key].length,3*count)
      const end=offset+3*count
      const error=rmsMm(delta[key],truth.subarray(offset,end))
      assert.ok(Math.abs(error-expected[i])<.001,key+' RMS '+error)
      assert.ok(rmsMm(delta[key],projection.subarray(offset,end))<.001,key+' reprojection')
      offset=end
    }
  })
}
