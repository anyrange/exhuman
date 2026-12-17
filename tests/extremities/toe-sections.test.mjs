import test from 'node:test'
import assert from 'node:assert/strict'
import {Vector3} from 'three'
import {topology} from '../../src/math/mesh.js'
import {toeSections} from '../../src/extremities/toe-sections.js'
import {controlsFor,toes} from '../../src/extremities/controls.js'

// Off-center elliptical cross sections. Deliberately vary the radii,
// centerline, sample density and toe length between the sections.
function fixture(sign=1){
  const xyz=[],piece=[],tri=[]
  const rings=[0,.012,.02,.024,.028,.0338,.036,.04]
  const point=(x,y,z)=>new Vector3(sign*x,y,z)
  for(const [i,z] of rings.entries())for(let j=0;j<12;j++){
    const a=j*Math.PI/6
    piece.push(xyz.length)
    const k=xyz.length/3,next=12*i+(j+1)%12
    xyz.push(...point(.07*z+(.011-.1*z)*Math.cos(a),.008*Math.sin(a),z).toArray())
    if(i)tri.push(k-12,k,next-12,k,next,next-12)
  }
  const graph=topology(piece.length,tri)
  return (...params)=>toeSections(xyz,piece,graph,point(0,0,0),point(0,0,.02),point(0,0,1),point(1,0,0),sign,...params)
}
function move(fn,x,y,z,sign=1){
  const delta=new Vector3()
  fn(new Vector3(sign*(.07*z+x),y,z),delta,1)
  assert.equal(delta.y,0)
  assert.equal(delta.z,0)
  return sign*delta.x
}
const close=(a,b)=>assert.ok(Math.abs(a-b)<1e-8,a+' vs '+b)

test('toe sections keep the measured center and work independently at shaft, joint and pulp',()=>{
  const bind=fixture()
  assert.equal(bind(0,0,0,0),null)
  const sections=[.012,.02,.0338]
  for(let i=0;i<3;i++){
    const values=[0,0,0,0]
    values[i]=15
    const f=bind(...values)
    for(const [j,z] of sections.entries()){
      close(move(f,0,0,z),0)
      close(move(f,.006,0,z),i===j?.0009:0)
    }
    close(move(f,.005,0,0),0)
    close(move(f,.005,0,.04),0)
  }
})

test('tip bias mirrors, preserves the dorsal nail and supports asymmetric half widths',()=>{
  for(const sign of [1,-1]){
    const f=fixture(sign)(0,0,0,15)
    const z=.0338
    const a=move(f,.005,0,z,sign),b=move(f,-.005,0,z,sign)
    assert.ok(a>0&&b>0)
    close(a,b)
    close(move(f,.005,.007,z,sign),0)
    close(move(f,.005,0,.012,sign),0)
  }
})

test('section channels default off and a local override takes precedence',()=>{
  const shape=controlsFor({bigtoePulpWidth:32,right:{bigtoePulpWidth:-12}},'right','shape')
  assert.equal(shape.bigtoePulpWidth,-12)
  for(const toe of toes){
    assert.equal(shape[toe+'ShaftWidth'],0)
    assert.equal(shape[toe+'JointWidth'],0)
    assert.equal(shape[toe+'PulpBias'],0)
  }
})

test('joint crest shifts and slopes in the local frame, leaving pad and nail stable',()=>{
  for(const sign of [1,-1]){
    const bind=fixture(sign)
    const section=bind(0,0,0,0,{height:1.5,shift:-2,tilt:3})
    const offset=(x,y,z,weight=1)=>{
      const delta=new Vector3()
      section(new Vector3(sign*(.07*z+x),y,z),delta,weight)
      close(delta.z,0)
      return [sign*delta.x,delta.y]
    }
    // Halfway between slice stations so the interpolated center is exact.
    const [x,y]=offset(0,.008,.0232)
    close(x,-.002);close(y,.0015)
    const a=offset(.0044,.008,.0232)[1],b=offset(-.0044,.008,.0232)[1]
    assert.ok(a<.0002&&b>.0028)
    close((a+b)*.5,y)
    close(offset(-.0044,.008,.0232,.5)[1],b*.5)
    for(const [h,z] of [[-.008,.024],[.008,.012],[.008,.0338],[.008,.04]]){
      for(const v of offset(.002,h,z))close(v,0)
    }
    const v=controlsFor({indextoeJointShift:-1,left:{indextoeJointShift:2}},sign>0?'left':'right','shape')
    assert.equal(v.indextoeJointShift,sign>0?2:-1)
    assert.equal(v.indextoeJointHeight,0)
    assert.equal(v.middletoeJointTilt,0)
  }
})

test('extreme combined crest edits keep sections oriented through the side wall',()=>{
  for(const shift of [-2.5,2.5])for(const tilt of [-3.5,3.5])for(const height of [-1.5,2.5]){
    const f=fixture()(0,0,0,0,{height,shift,tilt})
    function point(x,y){
      const p=new Vector3(x+.07*.024,y,.024),delta=new Vector3()
      f(p,delta,1)
      return p.add(delta)
    }
    for(let i=-9;i<=9;i++)for(let j=-2;j<=10;j++){
      const x=i*.0009,y=j*.0008,p=point(x,y)
      const h=point(x+.00001,y).sub(p),v=point(x,y+.00001).sub(p)
      assert.ok(h.cross(v).z>0)
    }
  }
})
