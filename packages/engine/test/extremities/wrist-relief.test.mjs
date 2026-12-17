import test from 'node:test'
import assert from 'node:assert/strict'
import {Quaternion,Vector3} from 'three'
import {digitControls} from '../../src/extremities/controls.js'
import {digitAngles} from '../../src/extremities/angles.js'
import {createWristRelief} from '../../src/extremities/wrist-relief.js'

const jointNames=['hand_l','lowerarm_l','hand_r','lowerarm_r']
// A synthetic pair of wrists. Sample the outer prominence, the wrist
// center, the thumb side, a knuckle and the mid-forearm on each side.
const samples=[[0,-.009,.021],[0,0,0],[0,-.009,-.021],[.08,0,.02],[-.11,0,.02],
  [.024,.010,-.036],[.081,.032,-.06]]
function fixture(bend=0,tilt=0,rotate=new Quaternion(),scale=1){
  const positions=[],joints=[],rotations=[]
  for(const sign of [1,-1]){
    const center=new Vector3(sign*.26,1.1,.12)
    const point=(x,y,z)=>new Vector3(x,y,z).multiplyScalar(sign).add(center)
      .multiplyScalar(scale).applyQuaternion(rotate).toArray()
    const along=Math.sqrt(1-bend**2-tilt**2)
    joints.push(...point(0,0,0),...point(-.22*along,-.22*bend,.22*tilt))
    rotations.push(...rotate.toArray(),...rotate.toArray())
    for(const p of samples)positions.push(...point(...p))
  }
  return {positions:Float64Array.from(positions),joints:Float64Array.from(joints),
    rotations:Float64Array.from(rotations)}
}
const active=()=>fixture(.5,.5)
const both={wristSupport:100}
const offset=(posed,initial,i)=>new Vector3().fromArray(posed.positions,3*i)
  .sub(new Vector3().fromArray(initial.positions,3*i))

test('wrist support is an optional surface action and adds no bone rotation',()=>{
  const c=digitControls.find(c=>c.id==='wristSupport')
  assert.deepEqual([c.area,c.group,c.kind,c.min,c.max,c.unit],['Hands','Wrist','pose',0,100,'%'])
  const angles={hand_l:[5,-18,-33]}
  assert.equal(digitAngles(both,angles),angles)
  const relieve=createWristRelief({jointNames})
  for(const amount of [undefined,0,-5,'44',NaN,Infinity]){
    assert.deepEqual(relieve(active(),{wristSupport:amount},fixture()),active())
  }
  for(const [bend,tilt] of [[0,0],[.5,0],[0,.5],[-.5,.5],[.5,-.5]]){
    assert.deepEqual(relieve(fixture(bend,tilt),both,fixture()),fixture(bend,tilt))
  }
})

test('combined bends preserve binds, joints, fingers and the opposite wrist when overridden',()=>{
  const rest=fixture(),before=active(),relieve=createWristRelief({jointNames})
  const result=relieve(active(),both,rest)
  assert.deepEqual(rest,fixture())
  assert.deepEqual(result.joints,before.joints)
  assert.deepEqual(result.rotations,before.rotations)
  const shift=offset(result,before,0)
  assert.ok(shift.z>.001&&shift.length()<.004)
  assert.ok(offset(result,before,samples.length).add(shift).length()<1e-12)
  for(let i=1;i<2*samples.length;i++){
    if(i!==samples.length)assert.equal(offset(result,before,i).length(),0)
  }
  const local=relieve(active(),{wristSupport:50,right:{wristSupport:0}},rest)
  assert.ok(offset(local,before,0).multiplyScalar(2).distanceTo(shift)<1e-12)
  assert.equal(offset(local,before,samples.length).length(),0)
  assert.deepEqual(relieve(active(),{wristSupport:200},rest),result)
  assert.deepEqual(relieve(active(),both,rest),result)
})

test('the displacement follows arm rotation, fitted scale and the continuous bend transition',()=>{
  const relieve=createWristRelief({jointNames}),rest=fixture()
  const shift=offset(relieve(active(),both,rest),active(),0)
  const midway=offset(relieve(fixture(.32,.5),both,rest),fixture(.32,.5),0)
  assert.ok(midway.length()>.4*shift.length()&&midway.length()<.6*shift.length())
  const q=new Quaternion().setFromAxisAngle(new Vector3(1,2,3).normalize(),1.2)
  const atScale=()=>fixture(.5,.5,q,1.25)
  const posed=relieve(atScale(),both,fixture(0,0,new Quaternion(),1.25))
  assert.ok(offset(posed,atScale(),0).distanceTo(shift.applyQuaternion(q).multiplyScalar(1.25))<1e-12)
  const tilted=fixture(0,0,q)
  const turned=offset(relieve(active(),both,tilted),active(),0)
  assert.ok(turned.distanceTo(offset(relieve(active(),both,rest),active(),0))<1e-12)
})

test('the thumb pad tucks only during adduction and extension, without moving the tip',()=>{
  const names=[...jointNames,'thumb_01_l','thumb_02_l','thumb_01_r','thumb_02_r']
  const relieve=createWristRelief({jointNames:names})
  function thumb(bend=0,adduction=0){
    const pose=fixture(bend,0)
    const joints=[...pose.joints],z=-.55+adduction
    for(const sign of [1,-1]){
      const base=new Vector3(sign*.28,1.11,.1)
      const axis=new Vector3(Math.sqrt(1-z*z),0,z).multiplyScalar(sign*.045)
      joints.push(...base.toArray(),...axis.add(base).toArray())
    }
    pose.joints=Float64Array.from(joints)
    return pose
  }
  const rest=thumb(),before=thumb(.5,.3)
  assert.deepEqual(relieve(thumb(.5,.3),{},rest),before)
  for(const [bend,adduction] of [[0,.3],[.5,-.2],[.5,0],[.5,.1]]){
    assert.deepEqual(relieve(thumb(bend,adduction),both,rest),thumb(bend,adduction))
  }
  const result=relieve(thumb(.5,.3),both,rest)
  const delta=offset(result,before,5)
  assert.ok(delta.y>.001&&delta.z>.001&&delta.length()<.004)
  assert.ok(offset(result,before,samples.length+5).add(delta).length()<1e-12)
  for(const i of [0,1,3,4,6])assert.equal(offset(result,before,i).length(),0)
  const partial=relieve(thumb(.5,.185),{left:both},rest)
  assert.ok(offset(partial,thumb(.5,.185),5).multiplyScalar(2).distanceTo(delta)<1e-12)
  assert.equal(offset(partial,thumb(.5,.185),samples.length+5).length(),0)
  assert.deepEqual(result.joints,before.joints)
  assert.deepEqual(rest,thumb())
})

test('missing joints, invalid frames and aliased bind positions disable support safely',()=>{
  const relieve=createWristRelief({jointNames})
  const invalid=fixture(),flat=fixture(),collapsed=fixture()
  invalid.joints.fill(NaN)
  flat.rotations.fill(0)
  collapsed.joints.fill(0)
  for(const rest of [undefined,{},invalid,flat,collapsed,{positions:fixture().positions}]){
    assert.deepEqual(relieve(active(),both,rest),active())
  }
  const rest=fixture()
  const out={...active(),positions:rest.positions.subarray()}
  assert.equal(relieve(out,both,rest),out)
  assert.deepEqual(rest,fixture())
  assert.deepEqual(createWristRelief({jointNames:[]})(active(),both,rest),active())
})
