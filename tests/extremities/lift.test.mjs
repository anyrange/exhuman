import {test} from 'node:test'
import assert from 'node:assert/strict'
import {Vector3,Quaternion} from 'three'
import {createLegLift} from '../../src/extremities/lift.js'
import {normals} from '../../src/math/mesh.js'

// Two straight, synthetic legs with a sloped foot and a blended ankle.
function fixture(){
  const jointNames=['pelvis'],parents=[-1],joints=[0,.91,0],p=[],triangles=[]
  const offsets=[0],jointIds=[],weights=[]
  for(const sign of [1,-1]){
    const x=.1*sign,base=jointNames.length
    for(const name of ['thigh','calf','foot','ball','bigtoe_01']){
      parents.push(name==='thigh'?0:jointNames.length-1)
      jointNames.push(name+(sign>0?'_l':'_r'))
    }
    joints.push(x,.91,0, x,.48,0, x,.08,0, x,.02,.14, x,.01,.17)
    const v=p.length/3
    p.push(x,.08,.04, x+.03,0,.19, x-.03,0,.19)
    triangles.push(v,v+1,v+2)
    jointIds.push(base+1,base+2,base+3,base+4)
    weights.push(.3,.7,1,1)
    offsets.push(jointIds.length-2,jointIds.length-1,jointIds.length)
  }
  const positions=Float32Array.from(p)
  const body={jointNames,parents,anchor:positions.slice(),triangles}
  const rotations=Float32Array.from(jointNames.flatMap(()=>[0,0,0,1]))
  new Quaternion().setFromAxisAngle(new Vector3(1,0,0),.21).toArray(rotations,20)
  return {body,model:{positions,joints:Float32Array.from(joints),rotations,
    normals:normals(positions,triangles),skin:{jointIds,offsets,weights}}}
}
const at=(a,i)=>new Vector3().fromArray(a,i*3)
const rotation=(m,i)=>new Quaternion().fromArray(m.rotations,i*4).normalize()
const close=(value,target)=>assert.ok(Math.abs(value-target)<1e-6,value+' vs '+target)

test('small lift preserves both segment lengths and the other leg throughout a reversal',()=>{
  const {body,model}=fixture(),saved=structuredClone(model)
  const lift=createLegLift(body,model)
  for(const side of ['left','right']){
    const base=side==='left'?1:6,other=side==='left'?6:1
    let last=at(model.joints,base+1)
    for(let i=1;i<=40;i++){
      const frame=lift(model,side,i/40)
      const hip=at(frame.joints,base),knee=at(frame.joints,base+1),ankle=at(frame.joints,base+2)
      close(hip.distanceTo(knee),.43)
      close(knee.distanceTo(ankle),.4)
      assert.ok(knee.z>last.z&&knee.distanceTo(last)<.006)
      assert.ok(knee.y>=last.y)
      last=knee
      for(let k=other;k<other+5;k++){
        assert.deepEqual(at(frame.joints,k),at(model.joints,k))
        assert.deepEqual(rotation(frame,k),rotation(model,k))
      }
      const j=side==='left'?9:0
      assert.deepEqual(frame.positions.slice(j,j+9),model.positions.slice(j,j+9))
      if(i===40){
        assert.ok(ankle.y>.13&&ankle.y<.14&&ankle.z>.035&&ankle.z<.04)
        close(rotation(frame,base+2).angleTo(rotation(model,base+2)),8*Math.PI/180)
        assert.ok(frame.positions[9-j+4]>.02)
      }
    }
    const halfway=lift(model,side,.5).positions.slice()
    lift(model,side,.2)
    assert.deepEqual(lift(model,side,.5).positions,halfway)
    assert.equal(lift(model,side,0),model)
  }
  assert.deepEqual(model,saved)
})

test('ankle blends skin, inherits toe articulation, and supplies fresh normals',()=>{
  const {body,model}=fixture()
  const frame=createLegLift(body,model)(model,'left',1)
  const local=m=>rotation(m,4).invert().multiply(rotation(m,5))
  close(local(model).angleTo(local(frame)),0)
  const ankle=at(frame.joints,3)
  const offset=at(model.positions,0).sub(at(model.joints,3))
  const target=ankle.clone().addScaledVector(offset.clone().applyQuaternion(rotation(frame,2)),.3)
    .addScaledVector(offset.clone().applyQuaternion(rotation(frame,3)),.7)
  close(at(frame.positions,0).distanceTo(target),0)
  assert.deepEqual(frame.normals,normals(frame.positions,body.triangles))
  assert.notDeepEqual(frame.normals,model.normals)
})
