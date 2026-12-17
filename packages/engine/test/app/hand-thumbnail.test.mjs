import test from 'node:test'
import assert from 'node:assert/strict'
import {Vector3,BufferGeometry,Float32BufferAttribute,Mesh,Group} from 'three'
import {handThumbnailCamera} from '../../src/app/hand-thumbnail.js'

// Mirrored synthetic palms, long fingertips and an unrelated elbow.
const left=[.4,1,0, .49,1,.03, .49,1,-.03, .57,.98,.02, .55,.96,-.02, .46,1,.07]
const mirror=a=>a.map((v,i)=>i%3===0?-v:v)
const rig={
  anchor:[...left,...mirror(left),.27,.97,-.09],
  jointNames:['l','r'].flatMap(s=>['hand','index_01','middle_01','ring_01','pinky_01'].map(k=>k+'_'+s)),
  jointBase:[1,-1].flatMap(s=>[40*s,100,0, 49*s,100,3, 49*s,100,1, 49*s,100,-1, 49*s,100,-3])
}
function inside(point,camera){
  const {x,y,z}=point.clone().project(camera)
  return Math.max(Math.abs(x),Math.abs(y),Math.abs(z))<1
}

test('hand cards face the dorsal surface, mirror both sides and ignore unrelated limbs',()=>{
  const posed=rig.anchor.slice()
  posed[9]+=.023
  posed[9+left.length]-=.023
  const a=handThumbnailCamera(rig,posed,'left')
  const b=handThumbnailCamera(rig,posed,'right')
  assert.ok(a.position.y>1&&b.position.y>1)
  for(let i=0;i<left.length;i+=3){
    const v=new Vector3().fromArray(posed,i),w=new Vector3().fromArray(posed,i+left.length)
    assert.ok(inside(v,a)&&inside(w,b))
    v.project(a);w.project(b)
    assert.ok(Math.abs(v.x+w.x)<1e-8&&Math.abs(v.y-w.y)<1e-8)
  }
  const separate={...rig,anchor:left}
  const same=handThumbnailCamera(separate,posed,'left')
  assert.deepEqual(same.position,a.position)
  assert.deepEqual(same.projectionMatrix,a.projectionMatrix)
})

test('framing includes the transformed free edge of raised nails and excludes unrelated meshes',()=>{
  const mesh=new Group(),geometry=new BufferGeometry()
  geometry.setAttribute('position',new Float32BufferAttribute([0,0,0,.015,0,-.003,.015,.003,0],3))
  const other=new Mesh(geometry)
  other.position.set(1,3,7)
  mesh.add(other)
  const a=handThumbnailCamera(rig,rig.anchor,'left',mesh)
  const plate=new Mesh(geometry)
  plate.userData.fingerJoint=0
  plate.position.set(.55,.96,-.02)
  mesh.add(plate)
  const tip=new Vector3().fromBufferAttribute(geometry.attributes.position,1).add(plate.position)
  assert.ok(!inside(tip,a))
  const b=handThumbnailCamera(rig,rig.anchor,'left',mesh)
  assert.ok(inside(tip,b))
  assert.ok(inside(new Vector3(.4,1,0),b))
  assert.ok(b.top<a.top*1.5)
})
