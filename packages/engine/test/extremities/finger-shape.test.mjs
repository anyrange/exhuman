import test from 'node:test'
import assert from 'node:assert/strict'
import {Quaternion,Vector3} from 'three'
import {topology} from '../../src/math/mesh.js'
import {controlsFor,digitControls,fingers} from '../../src/extremities/controls.js'
import {fingerProportions,fingerSections,thumbWeb} from '../../src/extremities/finger-shape.js'

const close=(x,y)=>assert.ok(Math.abs(x-y)<1e-8,x+' vs '+y)
const v=(z,x=0,y=0)=>new Vector3(x,y,z)
const line=(origin,axis,length)=>({origin,v:axis,length})
const reach=.024,pip=.042,dip=.068
const finger=[line(v(0),v(1),pip),line(v(pip),v(1),dip-pip),line(v(dip),v(1),Infinity)]
const thumb=[line(v(0),v(1),pip),line(v(pip),v(1),Infinity)]
const move=(fn,p,w=1)=>{
  const delta=new Vector3()
  fn(p,delta,w)
  return delta
}

// Off-axis tapered sections whose mesh rings deliberately miss the hinges.
// The section center can only be recovered by interpolating edge crossings.
function fixture(mirror=1,lines=finger){
  const positions=[],piece=[],triangles=[]
  const point=(t,x=0)=>v(t,mirror*(t*.08+x))
  const radius=t=>.009-.025*t
  const rings=[0,.011,.017,.027,.033,.038,.046,.052,.059,.062,.07,.081,.09]
  for(const [i,t] of rings.entries())for(let j=0;j<12;j++){
    const a=j*Math.PI/6,k=positions.length/3,next=12*i+(j+1)%12
    piece.push(positions.length)
    positions.push(...point(t,radius(t)*Math.cos(a)).toArray())
    positions[k*3+1]=.007*Math.sin(a)
    if(i)triangles.push(k-12,k,next-12,k,next,next-12)
  }
  const adjacency=topology(piece.length,triangles)
  const bind=(...args)=>fingerSections(positions,piece,adjacency,lines,v(0,mirror),reach,...args)
  return {bind,point,radius,positions,piece,adjacency}
}

test('finger widths independently shape the two shafts, PIP and DIP, clearing the web and nail',()=>{
  const {bind,point}=fixture()
  assert.equal(bind(0,0,0,0),null)
  const levels=[.62*pip,pip,pip+.55*(dip-pip),dip]
  for(const [control,region] of [[0,[0,2]],[1,[1]],[2,[3]]]){
    const values=[0,0,0,0]
    values[control]=12
    const act=bind(...values)
    for(const [i,t] of levels.entries()){
      close(move(act,point(t)).length(),0)
      const delta=move(act,point(t,.005))
      close(delta.x,region.includes(i)?.0006:0)
      close(delta.y,0)
      close(delta.z,0)
    }
    for(const t of [-.005,0,.009,dip+.4*reach,dip+reach])close(move(act,point(t,.006)).length(),0)
  }
})

test('joint bias redistributes the two half-widths in mirrored frames',()=>{
  for(const sign of [-1,1]){
    const {bind,point,radius}=fixture(sign)
    const act=bind(0,0,0,8)
    for(const t of [pip,dip]){
      const r=radius(t)
      for(const x of [-r,r])close(move(act,point(t,x),.5).x,sign*r*.04)
      close(move(act,point(t)).length(),0)
    }
    close(move(act,point(.62*pip,.005)).length(),0)
  }
})

test('PIP definition shapes the distal shoulder and diagonal surfaces on both hands',()=>{
  for(const sign of [-1,1]){
    const {bind,point}=fixture(sign)
    const act=bind(0,0,0,0,100)
    const wall=t=>point(t,.006)
    const peak=move(act,wall(pip+.25*(dip-pip)))
    assert.ok(sign*peak.x>sign*move(act,wall(pip)).x)
    assert.ok(sign*peak.x>sign*move(act,wall(pip+.5*(dip-pip))).x)
    for(const y of [-.005,.005]){
      const p=point(pip,.005).setY(y)
      const delta=move(act,p)
      assert.ok(sign*delta.x<0&&y*delta.y<0)
      close(delta.z,0)
      close(move(act,p,.5).distanceTo(delta.multiplyScalar(.5)),0)
      close(move(act,point(pip).setY(y)).length(),0)
    }
    for(const t of [0,.25*pip,dip,dip+reach])close(move(act,wall(t)).length(),0)
  }
  assert.equal(fixture(1,thumb).bind(0,0,0,0,100),null)
  const values={indexPipDefinition:114,left:{indexPipDefinition:0}}
  const right=controlsFor(values,'right','shape')
  assert.equal(right.indexPipDefinition,100)
  assert.equal(right.middlePipDefinition,0)
  assert.equal(right.thumbPipDefinition,undefined)
  assert.equal(controlsFor(values,'left','shape'),null)
})

test('finger sections follow a resized and rotated hand and skip incomplete cross-sections',()=>{
  const {bind,point,positions,piece,adjacency}=fixture()
  const scale=.55
  const q=new Quaternion().setFromAxisAngle(v(-1,2,3).normalize(),1.7)
  const rotate=p=>p.clone().applyQuaternion(q)
  const place=p=>rotate(p).multiplyScalar(scale).add(v(.32,.5,1.25))
  const lines=finger.map(l=>line(place(l.origin),rotate(l.v),l.length*scale))
  const mesh=[]
  for(const i of piece)mesh.push(...place(new Vector3().fromArray(positions,i)).toArray())
  const args=[-8,5,12,-3,75]
  const act=bind(...args)
  const fit=indices=>fingerSections(mesh,indices,adjacency,lines,rotate(v(0,1)),reach*scale,...args)
  const transformed=fit(piece)
  for(const t of [.63*pip,pip,.059,dip,dip+.006]){
    const p=point(t,.005).setY(-.004)
    close(move(transformed,place(p)).distanceTo(rotate(move(act,p)).multiplyScalar(scale)),0)
  }
  assert.equal(fit(piece.filter(i=>positions[i+2]<.055)),null)
})

test('thumb has one IP joint, and side-local zeros override shared anatomy',()=>{
  const {bind,point}=fixture(1,thumb)
  const act=bind(-10,14)
  close(move(act,point(.5*pip,.006)).x,-.0006)
  close(move(act,point(pip,.006)).x,.00084)
  close(move(act,point(pip+.5*reach,.006)).x,0)
  const data={indexShaftWidth:-12,thumbIpPosition:4,right:{indexShaftWidth:0}}
  assert.equal(controlsFor(data,'left','shape').indexShaftWidth,-12)
  const right=controlsFor(data,'right','shape')
  assert.equal(right.indexShaftWidth,0)
  assert.equal(right.thumbIpPosition,4)
  assert.equal(right.thumbDistalJointWidth,undefined)
  assert.equal(right.thumbDipPosition,undefined)
  for(const id of fingers)assert.equal(right[id+'JointWidth'],0)
  const positions=digitControls.filter(c=>c.area==='Hands'&&/(Pip|Dip|Ip)Position$/.test(c.id))
  assert.equal(positions.length,9)
  assert.ok(positions.every(c=>c.kind==='shape'&&c.unit==='mm'&&c.step===.1))
})

test('joint positioning redistributes adjacent lengths and carries helper joints through a bent chain',()=>{
  assert.equal(fingerProportions(finger,reach,0,0,0),null)
  const p=v(pip),a=v(1,0,.25).normalize(),b=v(1,0,.37).normalize()
  const d=p.clone().addScaledVector(a,dip-pip),end=d.clone().addScaledVector(b,reach)
  const chain=[finger[0],line(p,a,dip-pip),line(d,b,Infinity)]
  const act=fingerProportions(chain,reach,0,3,-1.7)
  const [root,P,D,tip]=[v(0),p,d,end].map(p=>p.clone().add(move(act,p)))
  close(root.length(),0)
  close(P.distanceTo(root),pip+.003)
  close(P.distanceTo(D),dip-pip-.0047)
  close(D.distanceTo(tip),reach+.0017)
  close(P.distanceTo(root)+D.distanceTo(P)+tip.distanceTo(D),dip+reach)
  close(move(act,p.clone().add(v(0,.005))).distanceTo(move(act,p)),0)
  close(move(act,d,.5).length(),.5*move(act,d).length())
  const ip=fingerProportions(thumb,reach,0,3)
  close(move(ip,p).z,.003)
  close(move(ip,v(pip+reach)).z,0)
})

test('opposing joint shifts cannot invert or collapse a short segment',()=>{
  const lines=[line(v(0),v(1),.028),line(v(.028),v(1),.018),line(v(.046),v(1),Infinity)]
  for(const first of [-5,5])for(const last of [-5,5]){
    const act=fingerProportions(lines,.018,-.22,first,last)
    const at=t=>.78*t+move(act,v(t)).z
    let prior=at(0)
    for(let i=1;i<=640;i++){
      const next=at(i*.0001)
      assert.ok(next>prior)
      prior=next
    }
    close(prior,.064*.78)
    assert.ok(at(.046)-at(.028)>=.7*.018*.78-1e-9)
    assert.ok(prior-at(.046)>=.7*.018*.78-1e-9)
  }
})

function webFixture(sign=1,size=1){
  const p=(t,s,h)=>v(size*.03*t,sign*size*.025*s,size*.024*h)
  const index=p(1,0,0),thumb=p(0,1,1),ip=p(.9,1,1)
  const bind=depth=>thumbWeb(index,thumb,ip,v(1),v(0,sign),v(0,0,1),depth)
  return {p,index,thumb,ip,bind}
}

test('web depth carries the dorsal fold toward the thumb and spares the finger tips on both hands',()=>{
  for(const sign of [1,-1]){
    const {p,index,thumb,ip,bind}=webFixture(sign)
    assert.equal(bind(0),null)
    const act=bind(3)
    const margin=move(act,p(.1,.45,1)),fold=move(act,p(.1,.5,.2))
    close(margin.z,-.003)
    close(margin.y,0)
    assert.ok(sign*margin.x>0&&sign*fold.x>0)
    assert.ok(Math.abs(fold.z)<Math.abs(margin.z))
    // Along the proximal phalanx the displacement ends before the IP.
    for(const point of [index,ip,p(.62,.5,1),p(1.3,.4,.2),p(-.8,.5,.4),p(.2,-.2,.3),p(.1,1.3,.5)]){
      close(move(act,point).length(),0)
    }
    assert.equal(thumbWeb(index,thumb,thumb,v(1),v(0,sign),v(0,0,1),3),null)
  }
  const settings={thumbWebDepth:7,left:{thumbWebDepth:-7}}
  assert.equal(controlsFor(settings,'left','shape').thumbWebDepth,-2)
  assert.equal(controlsFor(settings,'right','shape').thumbWebDepth,4)
})

test('both web depth limits preserve oriented surface area on short and full-size hands',()=>{
  for(const size of [.42,1]){
    const {bind,p}=webFixture(1,size)
    const step=.04
    for(const depth of [-2,4]){
      const act=bind(depth)
      function at(t,s,h){
        const point=p(t,s,h)
        return point.add(move(act,point))
      }
      for(const h of [.2,.55,.8,1,1.3]){
        for(let t=-.6;t<1.2;t+=step)for(let s=0;s<1.15;s+=step){
          const a=at(t,s,h),b=at(t+step,s,h),c=at(t,s+step,h)
          assert.ok(b.sub(a).cross(c.sub(a)).y>0)
        }
      }
    }
  }
})
