import test from 'node:test'
import assert from 'node:assert/strict'
import {bodyExtras} from '../../src/epic/body-extras.js'

// A triangle, a pair of core joints, a twist helper and a surface anchor.
const api=bodyExtras({
  vertexCount:3,triangles:[0,1,2],jointNames:['left','right','twist','anchor'],
  surface:[[2,3]],dependent:[[2,[[0,.75],[1,.25]]]],
  rawNames:['local_arm_l_0','local_arm_r_0','local_joint_arm_l_0','local_joint_arm_r_0'],
  globalCount:1,globalBasis:[1,1,0,0],hierarchy:[],contours:[]
})

test('archive projection preserves asymmetric local channels and separates the global component',()=>{
  const raw=Float32Array.of(5,1,4,7)
  const gui=api.archiveGui(raw)
  assert.deepEqual(gui,Float32Array.of(2,-2,4,7,3))
  assert.deepEqual(api.archiveRaw(gui),raw)
  gui[4]++
  assert.deepEqual(api.archiveRaw(gui),Float32Array.of(6,2,4,7))
  assert.throws(()=>api.archiveRaw(raw),/control layout/)
  assert.throws(()=>api.archiveGui([1,2,3,NaN]),/control layout/)
})

test('rebinding moves the surface anchor without drifting the skeleton',()=>{
  const positions=Float32Array.of(0,0,0,1,0,0,0,1,0)
  const joints=Float32Array.of(1,2,3,5,6,7,0,0,0,0,0,0)
  api.updateBind(positions,joints)
  assert.deepEqual(joints,Float32Array.of(1,2,3,5,6,7,2,3,4,0,1,0))
  positions[7]=2
  for(let i=0;i<10;i++)api.updateBind(positions,joints)
  assert.deepEqual(joints,Float32Array.of(1,2,3,5,6,7,2,3,4,0,2,0))
  assert.deepEqual(api.archiveNormals(0,positions),Float32Array.of(0,0,1,0,0,1,0,0,1))
  assert.throws(()=>api.updateBind(positions.subarray(3),joints),/dimensions/)
  assert.throws(()=>api.archiveNormals(1,positions),/normals layout/)
})

test('controls blend in donor order while masked displacements share one baseline',()=>{
  const masks={keys:['arm_l','arm_r'],ids:[0,1],weights:[.5,1],table:{
    arm_l:{shape:[0],skeleton:[2],joints:[0],offset:0,count:1},
    arm_r:{shape:[1],skeleton:[3],joints:[1],offset:1,count:1}
  }}
  const donor=(value,alpha)=>({
    file:{raw:new Float32Array(4).fill(value)},alpha,
    offset:{v:new Float32Array(9).fill(value),j:new Float32Array(12).fill(value),
      scale:value,seam:new Float32Array(alpha?9:0).fill(value),floor:true}
  })
  const base=donor(1,0),sources=[donor(3,.25),donor(5,.5)]
  const mix=(region,type,symmetry=false)=>api.blendRegions(masks,base.file,base.offset,sources,region,symmetry,type)
  const all=mix('Whole','Both')
  assert.deepEqual(all.raw,new Float32Array(4).fill(3.25))
  assert.equal(all.scale,3.25)
  assert.equal(all.j[0],3.5)
  assert.equal(all.v[0],2.25)
  assert.equal(all.v[3],3.5)
  assert.equal(all.seam[0],1.625)
  const single=mix('arm_l','Shape')
  assert.deepEqual(single.raw,Float32Array.of(3.25,1,1,1))
  assert.equal(single.v[3],1)
  const pair=mix('arm_r','Skeleton',true)
  assert.deepEqual(pair.raw,Float32Array.of(1,1,3.25,3.25))
  assert.equal(pair.scale,1)
  assert.equal(pair.seam.length,0)
  assert.deepEqual(base.file.raw,new Float32Array(4).fill(1))
  assert.deepEqual(base.offset.v,new Float32Array(9).fill(1))
})

test('pad size changes only the dead zone and camera focal lengths round trip',()=>{
  assert.deepEqual(api.blendWeights(0,.005),[0,0,0])
  assert.ok(api.blendWeights(0,.005,2)[1]>0)
  const weights=api.blendWeights(0,.5,2)
  assert.ok([0,.25,.25].every((w,i)=>Math.abs(w-weights[i])<1e-6))
  assert.throws(()=>api.blendWeights(0,0,0),RangeError)
  for(const length of [35,50,100])assert.ok(Math.abs(api.camera.focal(api.camera.field(length))-length)<.0001)
})
