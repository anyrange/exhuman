import {test} from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import {createToeRefinement} from '../../src/extremities/toe-refinement.js'
import {createPatch} from '../../src/dynamics/refine.js'
import {contactSurface} from '../../src/studio/contact-surface.js'
import {expand} from '../../src/math/mesh.js'

// Two curved skin patches, each with a UV seam along its diagonal.
function fixture(){
  const anchor=[],normals=[],triangles=[]
  for(const x of [-.13,.13]){
    const i=anchor.length/3
    for(const [u,v] of [[-1,0],[1,0],[1,1],[-1,1]]){
      anchor.push(x+.003*u,.02,.18+.006*v)
      normals.push(.6*u,.8,0)
    }
    triangles.push(i,i+2,i+1,i,i+3,i+2)
  }
  const body={
    engine:'epic',anchor:Float32Array.from(anchor),triangles:Uint32Array.from(triangles),
    jointNames:['indextoe_02_r','indextoe_02_l','ball_r'],nailMask:new Float32Array(8),
    offsets:Uint32Array.from({length:9},(_,i)=>i),jointIds:Uint16Array.of(0,0,0,0,1,1,1,1),
    baseIndex:Uint32Array.from(triangles),indices:Uint32Array.from(triangles,(_,i)=>i)
  }
  const frame={positions:body.anchor.slice(),normals:Float32Array.from(normals)}
  return {body,frame,tips:createToeRefinement(body)}
}
function look(right,left=0){
  return {footDetail:{right:{tipSmoothness:right},left:{tipSmoothness:left}}}
}
function rise(patch,a,b){
  const {parents,base,positions:p}=patch
  for(let k=0;k<parents.length;k+=2){
    const x=parents[k],y=parents[k+1]
    if(x===a&&y===b||x===b&&y===a)return p[3*(base+k/2)+1]-.5*(p[3*x+1]+p[3*y+1])
  }
  return null
}

test('toe refinement is opt-in, side-local and leaves pressure patches authoritative',()=>{
  const {body,frame,tips}=fixture(),before=structuredClone(frame)
  for(const options of [{},look(0),{...look(70),stockings:25},{...look(80),fittedStockings:true},{...look(80),shade:'wire'}])
    assert.equal(tips.update(frame,options),null)
  assert.equal(createToeRefinement({...body,engine:'other'}).update(frame,look(100)),null)
  const right=tips.update(frame,look(100))
  assert.equal(right.count,right.base+5)
  assert.equal(right.triangles.length,3*(8+2))
  assert.equal(rise(right,4,5),null)
  const high=rise(right,0,1)
  assert.ok(high>0&&high<=.00035)
  assert.equal(tips.update(frame,look(20)),right)
  assert.ok(rise(right,0,1)>0&&rise(right,0,1)<high)
  const both=tips.update(frame,look(100,20))
  assert.ok(rise(both,4,5)<rise(both,0,1))
  const left=tips.update(frame,look(0,100))
  assert.equal(rise(left,0,1),null)
  assert.equal(rise(left,4,5),high)
  assert.deepEqual(frame,before)
  assert.deepEqual(left.positions.slice(0,frame.positions.length),before.positions)
  assert.deepEqual(left.normals.slice(0,frame.normals.length),before.normals)
  const pressure=createPatch(body)(right.mask)
  assert.equal(pressure.triangles.length,3*(32+2))
  assert.equal(tips.update({...frame,refinement:pressure},look(100)),pressure)
  assert.equal(tips.update(frame,look(0)),null)
  tips.dispose()
})

test('split UV vertices share exact curved positions while their texture coordinates stay distinct',()=>{
  const {body,frame,tips}=fixture()
  const patch=tips.update(frame,look(100)),uv=patch.uvLayout()
  assert.equal(uv.index.length,patch.triangles.length)
  assert.equal(uv.parents.length,patch.parents.length+2)
  for(let i=0;i<uv.index.length;i++)assert.equal(uv.weld[uv.index[i]],patch.triangles[i])
  const mesh=new T.BufferGeometry(),contact=contactSurface()
  mesh.userData.toWelded=body.baseIndex
  mesh.setAttribute('position',new T.BufferAttribute(expand(frame.positions,body.baseIndex),3))
  mesh.setAttribute('normal',new T.BufferAttribute(expand(frame.normals,body.baseIndex),3))
  const attr=new T.BufferAttribute(Float32Array.from({length:2*uv.base},(_,i)=>i),2)
  mesh.setAttribute('uv',attr)
  mesh.computeBoundingBox();mesh.computeBoundingSphere()
  const draw=contact.update(mesh,patch)
  assert.equal(draw.drawRange.count,uv.index.length)
  for(let j=0,i=uv.base;j<uv.parents.length;j+=2,i++){
    const a=uv.parents[j],b=uv.parents[j+1]
    assert.equal(draw.attributes.uv.getX(i),.5*(attr.getX(a)+attr.getX(b)))
    assert.equal(draw.attributes.position.getY(i),patch.positions[3*uv.weld[i]+1])
    assert.ok(draw.userData.toWelded[i]<patch.base)
  }
  attr.setX(0,100);attr.needsUpdate=true
  assert.equal(contact.update(mesh,patch),draw)
  assert.equal(draw.attributes.uv.getX(uv.base),.5*(100+attr.getX(1)))
  assert.equal(contact.update(mesh,null),mesh)
  let disposed=false
  draw.addEventListener('dispose',()=>{disposed=true})
  contact.dispose();mesh.dispose()
  assert.equal(disposed,true)
})

test('nail-bearing triangles stay planar and the projection follows plate motion and floor contact',()=>{
  const {body,frame,tips}=fixture()
  body.nailMask[3]=1
  const patch=tips.update(frame,look(100))
  assert.equal(rise(patch,0,2),0)
  assert.ok(rise(patch,0,1)>0)
  const plate=new T.Mesh(new T.BoxGeometry(.002,.001,.005))
  plate.matrix.makeRotationZ(.43).setPosition(-.13,.02,.18)
  const group={children:[plate]}
  tips.update(frame,look(100),group)
  assert.equal(rise(patch,0,1),0)
  plate.matrix.setPosition(-.13,.03,.18)
  tips.update(frame,look(100),group)
  assert.ok(rise(patch,0,1)>0)
  frame.positions[1]=frame.positions[4]=0
  frame.normals[1]=frame.normals[4]=-.8
  tips.update(frame,look(100),group)
  assert.equal(rise(patch,0,1),0)
  plate.geometry.dispose();plate.material.dispose()
})

test('the same layout refits its neighbouring skin guards after a pose change',()=>{
  const {body,frame,tips}=fixture()
  body.jointIds.fill(2,4)
  const patch=tips.update(frame,look(100))
  assert.ok(rise(patch,0,1)>0)
  for(let k=0;k<12;k++)frame.positions[k+12]=frame.positions[k]+(k%3===1?.0004:0)
  assert.equal(tips.update(frame,look(100)),patch)
  assert.equal(rise(patch,0,1),0)
  frame.positions.set(body.anchor)
  tips.update(frame,look(100))
  assert.ok(rise(patch,0,1)>0)
})

test('a feathered nail mask releases only a support face wholly clear of its raised plate',()=>{
  const {body,frame,tips}=fixture()
  body.nailMask[3]=.01
  const patch=tips.update(frame,look(100))
  assert.equal(rise(patch,0,2),0)
  const plate=new T.Mesh(new T.BoxGeometry(.0009,.0005,.001))
  plate.userData.toeJoint='indextoe_02_r'
  const group={children:[plate]}
  // The midpoint is several mm clear. The third corner still supports
  // the plate, so the whole edge must stay on the original triangle.
  plate.matrix.makeRotationY(.32).setPosition(-.133,.02,.186)
  tips.update(frame,look(100),group)
  assert.equal(rise(patch,0,2),0)
  plate.matrix.setPosition(-.133,.022,.186)
  tips.update(frame,look(100),group)
  assert.ok(rise(patch,0,2)>0)
  tips.update(frame,look(100))
  assert.equal(rise(patch,0,2),0)
  plate.geometry.dispose();plate.material.dispose()
})
