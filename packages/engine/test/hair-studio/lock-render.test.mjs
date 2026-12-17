import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import {settings,N,stride} from '../../src/hair-studio/curves.js'
import {buildFrames,worldPoint} from '../../src/hair-studio/locks/frames.js'
import {buildCards} from '../../src/hair-studio/locks/cards.js'
import {bakeOptics} from '../../src/hair-studio/locks/optics.js'
import {hybridHair} from '../../src/hair-studio/locks/render.js'
import {detailOrder,detailSpan} from '../../src/hair-studio/locks/render-geometry.js'
import {size} from '../../src/hair-studio/contact.js'
import {supportBytes} from '../../src/hair-studio/locks/support.js'
import {bakeExposure} from '../../src/hair-studio/locks/exposure.js'
import {maxFan,packFan} from '../../src/hair-studio/locks/friction.js'

function sample(sections=false){
  const n=64,out=new Float32Array(n*stride),ids=new Uint16Array(n)
  const groups=[[],[]],fiberLocks=new Uint16Array(n)
  for(let i=0;i<n;i++){
    const group=i%2
    ids[i]=group;fiberLocks[i]=group;groups[group].push(i)
    for(let j=0;j<N;j++){
      const t=j/(N-1)
      const w=(i/n-.5)*.01
      out.set([.06*Math.sin(3*t)+w,1.71-.3*t,(group?1:-1)*(.035+.03*t)+.001*Math.cos(i)],i*stride+3*j)
    }
  }
  const fibers={out,ids,keys:Uint32Array.from(ids,(_,i)=>i),holds:[.25,.25],zones:[1,2]}
  const clusters={groups,parent:Uint16Array.of(0,1),representatives:Uint16Array.of(30,31)}
  const frames=buildFrames(fibers,clusters)
  const rig={frames,parent:clusters.parent,parentCount:2}
  const cards=buildCards(fibers,clusters,frames,{size:128,vertexBudget:128})
  const optics=bakeOptics(fibers,clusters,frames)
  const bake={rig,cards,optics,fiberLocks}
  if(sections)bake.exposure=bakeExposure(fibers,rig,fiberLocks)
  return {fibers,bake,view:hybridHair(bake,fibers)}
}

test('card vertices and fine detail reproduce the rest paths, including endpoints',()=>{
  const {bake,fibers,view}=sample()
  const [core,fringe,detail]=view.mesh.children
  assert.equal(core.geometry,fringe.geometry)
  assert.equal(core.castShadow,true)
  assert.equal(core.customDepthMaterial.uniforms,core.material.uniforms)
  assert.equal(core.material.depthWrite,true)
  assert.equal(fringe.material.depthWrite,false)
  assert.equal(detail.material.depthWrite,false)
  const uniforms=detail.material.uniforms
  assert.equal(uniforms.coverageMap.value.mipmaps.length,bake.cards.atlas.mips.length+1)
  const a=core.geometry.attributes.path.array
  function compare(local,k,s,source,off){
    const result=worldPoint(view.frames,s,local,k)
    for(let i=0;i<3;i++)assert.ok(Math.abs(result[i]-source[off+i])<1e-6)
  }
  for(let i=0;i<bake.cards.lockIds.length;i++){
    const s=bake.cards.lockIds[i]*N+bake.cards.stations[i]
    compare(a,i*4,s,bake.cards.positions,i*3)
  }
  const strips=core.geometry.attributes.strip
  for(const {first,count,tile} of bake.cards.cards){
    for(let i=first;i<first+count;i++){
      const t=strips.getZ(i)
      assert.ok(t>=0&&t<=1)
      assert.ok(Math.abs((tile.y+t*tile.h)/tile.size-bake.cards.uv[2*i+1])<1e-6)
    }
  }
  const order=detailOrder(bake,fibers),pixels=uniforms.detailPath.value.image.data
  assert.equal(new Set(order).size,fibers.ids.length)
  for(let i=0;i<order.length;i++)for(let j=0;j<N;j++){
    const id=order[i],s=bake.fiberLocks[id]*N+j
    compare(pixels,4*(i*N+j),s,fibers.out,id*stride+3*j)
  }
  view.dispose()
})

test('motion and axial twist use an independent, reusable palette and reset exactly',()=>{
  const {bake,view}=sample()
  const frames=view.frames,map=view.mesh.children[0].material.uniforms.framesMap.value
  const pixels=map.image.data.slice(),rest=frames.centers.slice()
  const delta=new Float32Array(N*4*2)
  const i=N-1
  delta[4*i]=.007;delta[4*i+3]=Math.PI/2
  view.applyMotion(delta)
  assert.notEqual(view.frames,frames)
  assert.deepEqual(frames.centers,rest)
  assert.ok(Math.abs(view.frames.centers[i*3]-rest[i*3]-.007)<1e-6)
  assert.ok(Math.abs(map.image.data[i*12+3]-view.frames.centers[i*3])<1e-6)
  const posed=view.frames
  assert.notDeepEqual(map.image.data,pixels)
  const moved=posed.normals.slice()
  delta[4*i+3]=0
  view.applyMotion(delta)
  assert.equal(view.frames,posed)
  assert.notDeepEqual(moved,view.frames.normals)
  assert.throws(()=>view.applyMotion(delta.subarray(0,8)),/changed/)
  view.applyMotion(null)
  assert.equal(view.frames,bake.rig.frames)
  assert.deepEqual(map.image.data,pixels)
  view.dispose()
})

test('visible sections change fine fiber radius without changing the thickness of the fill',()=>{
  const {view}=sample(true)
  const [core,,detail]=view.mesh.children,uniforms=core.material.uniforms
  const camera=new T.OrthographicCamera(-1,1,1,-1,.1,50)
  function draw(width,coverage){
    view.update({groom:{...settings(),coverage,width},hairColor:'#cab979'})
    core.onBeforeRender({getCurrentViewport:v=>v.set(0,0,1000,1000)},null,camera)
    core.onAfterRender()
    return [uniforms.opticalScale.value*uniforms.density.value,uniforms.finish.value.x,detail.geometry.instanceCount]
  }
  const thin=draw(30,100),thick=draw(120,100),dense=draw(30,140)
  assert.equal(thin[0],thick[0])
  assert.equal(thin[1]*4,thick[1])
  assert.equal(thin[1],dense[1])
  assert.ok(thin[2]>0&&thin[2]===thick[2])
  assert.ok(dense[0]>thin[0])
  view.dispose()
})

test('live and cached spreading use one sheared palette without widening the lighting frame',()=>{
  const {view,bake}=sample(true)
  const [core,fringe,detail]=view.mesh.children
  const map=core.material.uniforms.framesMap.value
  for(const pass of [fringe.material,detail.material,core.customDepthMaterial])
    assert.equal(pass.uniforms.framesMap.value,map)
  const data=map.image.data,rest=data.slice(),fan=new Float32Array(2*N)
  const delta=new Float32Array(8*N)
  const n=bake.rig.frames.normals
  for(let i=6;i<N;i++){
    fan[i]=.216
    for(let d=0;d<3;d++)delta[4*i+d]=n[i*3+d]*.00016*(i-6)**2
  }
  view.applyMotion(delta,fan)
  const live=data.slice()
  const j=N-1
  const vector=k=>new T.Vector3().fromArray(data,j*12+4*k)
  const w=vector(0),b=vector(1),t=vector(2)
  assert.ok(Math.abs(b.length()-1)<1e-5&&Math.abs(t.length()-1)<1e-5)
  assert.ok(Math.abs(w.dot(t))>.001)
  assert.ok(Math.abs(w.dot(b.cross(t))-1-fan[j])<1e-5)
  assert.deepEqual(data.subarray(0,3),rest.subarray(0,3))
  view.applyMotion(delta,packFan(fan))
  for(let i=0;i<data.length;i++)assert.ok(Math.abs(data[i]-live[i])<maxFan/510+1e-6)
  assert.throws(()=>view.applyMotion(delta,fan.slice(1)),/changed/)
  view.applyMotion(null)
  assert.deepEqual(data,rest)
  view.dispose()
})

test('coverage, diameter and tint are independent and transition to the correct contact source',()=>{
  const {view}=sample()
  const look={groom:{...settings(),width:39,coverage:140,edits:[{op:'Tint',hits:[[1,.75]]}]},hairColor:'#cab979'}
  const [core,,detail]=view.mesh.children,uniforms=core.material.uniforms
  const field={data:new Uint8Array(size.reduce((a,b)=>a*b))}
  view.useSurface(field)
  view.update(look,true)
  assert.equal(uniforms.checkBody.value,true)
  view.useSurface(null)
  assert.equal(uniforms.checkBody.value,false)
  assert.ok(Math.abs(uniforms.sun.value.length()-1)<1e-6)
  const originalWidth=uniforms.finish.value.x
  assert.ok(Math.abs(uniforms.density.value-1.4)<1e-6)
  for(const node of [core,detail]){
    const {dyeWeight,detail,lockId}=node.geometry.attributes
    for(let i=0;i<dyeWeight.count;i++)assert.equal(dyeWeight.getX(i),(detail??lockId).getX(i)*.75)
  }
  look.groom.coverage=0
  view.update(look)
  assert.equal(uniforms.density.value,0)
  assert.equal(uniforms.finish.value.x,originalWidth)
  const dye=core.geometry.attributes.dyeWeight
  const version=dye.version
  look.groom.accent='#301a08'
  view.update(look)
  assert.equal(dye.version,version)
  assert.equal(uniforms.accent.value.getHexString(),'301a08')
  look.groom.edits.push({op:'Untint',hits:[[1,1]]})
  view.update(look)
  assert.ok(dye.array.every(x=>x===0))
  assert.ok(detail.geometry.attributes.dyeWeight.array.every(x=>x===0))
  view.setDebug('Locks')
  assert.ok(uniforms.showLocks.value)
  view.setDebug('Hybrid')
  assert.ok(!uniforms.showLocks.value)
  view.dispose()
})

test('moving supports retain a snapshot of reused decoder arrays and clear on stop',()=>{
  const {view}=sample()
  const u=view.mesh.children[0].material.uniforms
  const a=new Uint8Array(supportBytes).fill(10),b=new Uint8Array(supportBytes).fill(200)
  view.useSupport(a,b,.25)
  assert.equal(u.checkSupport.value,true)
  assert.equal(u.supportMix.value,.25)
  a.fill(20);b.fill(100)
  assert.equal(u.supportA.value.image.data[0],10)
  assert.equal(u.supportB.value.image.data[0],200)
  view.useSupport(a,b,.7)
  assert.equal(u.supportA.value.image.data[0],20)
  assert.equal(u.supportB.value.image.data[0],100)
  view.useSupport(a)
  assert.equal(u.supportMix.value,0)
  assert.throws(()=>view.useSupport(a.subarray(4)),/support/)
  view.useSupport(null)
  assert.equal(u.checkSupport.value,false)
  view.dispose()
})

test('one extra moving row preserves all original station, root, tint and lock IDs through reset',()=>{
  const {bake,fibers,view}=sample()
  view.update({groom:{...settings(),edits:[{op:'Tint',hits:[[1,.75]]}]},hairColor:'#cab979'})
  const details=view.mesh.children[2],g=details.geometry,u=details.material.uniforms
  const path=u.detailPath.value.image.data.slice()
  const order=detailOrder(bake,fibers),bind=g.attributes.detail.array.slice()
  const before=g.attributes.spanEnd.array.slice()
  const tint=g.attributes.dyeWeight.array.slice()
  assert.ok(tint.includes(.75))
  assert.equal(g.drawRange.count,6*(N-1))
  assert.equal(before.byteLength,order.length)
  view.useSupport(new Uint8Array(supportBytes))
  assert.equal(g.drawRange.count,6*N)
  assert.ok(Math.max(...g.index.array)<g.attributes.position.count)
  for(const [i,id] of order.entries()){
    assert.equal(before[i],detailSpan(fibers.out,id))
    assert.ok(before[i]>0&&before[i]<N)
    assert.equal(bind[2*i],bake.fiberLocks[id])
    const original=[]
    for(let row=0;row<=N;row++){
      if(row===before[i])continue
      const j=row>before[i]?row-1:row
      original.push(path[(i*N+j)*4+3])
    }
    assert.deepEqual(original,Array.from({length:N},(_,j)=>j))
  }
  view.applyMotion(new Float32Array(bake.rig.parent.length*N*4))
  view.useSupport(null)
  view.applyMotion(null)
  assert.equal(g.drawRange.count,6*(N-1))
  assert.deepEqual(g.attributes.detail.array,bind)
  assert.deepEqual(g.attributes.spanEnd.array,before)
  assert.deepEqual(g.attributes.dyeWeight.array,tint)
  assert.deepEqual(u.detailPath.value.image.data,path)
  assert.deepEqual(view.frames.centers,bake.rig.frames.centers)
  view.dispose()
})

test('a raised shoulder outranks a slightly longer loose tip when selecting the moving row',()=>{
  const points=new Float32Array(stride)
  for(let j=0;j<N;j++)points.set([j<7?-.014:j<N-1?.014:.045,1.3,0],j*3)
  const shoulder={gap:x=>x<0?.024:.007}
  assert.equal(detailSpan(points,0),N-1)
  assert.equal(detailSpan(points,0,shoulder),7)
  // A short approach should not steal the only movable row from a free tip.
  for(let j=0;j<7;j++)points[3*j]=-.011
  assert.equal(detailSpan(points,0,shoulder),N-1)
  for(let j=0;j<N;j++)points[3*j+1]=1.63
  assert.equal(detailSpan(points,0,shoulder),0)
})

test('zoom changes active detail, and orbit only sorts the private draw indices',()=>{
  const {view,bake}=sample()
  const [core,,detail]=view.mesh.children
  const camera=new T.OrthographicCamera(-1,1,1,-1,.1,50)
  const indices=bake.cards.indices.slice()
  let opaqueCount
  function draw(z,zoom){
    camera.position.set(0,1.6,z)
    camera.lookAt(0,1.6,0);camera.zoom=zoom
    camera.updateMatrixWorld();camera.updateProjectionMatrix()
    core.onBeforeRender({getCurrentViewport:v=>v.set(0,0,1000,1000)},null,camera)
    opaqueCount=core.geometry.drawRange.count
    core.onAfterRender()
    assert.equal(core.geometry.drawRange.count,indices.length)
    return detail.geometry.instanceCount
  }
  const near=draw(3,1),order=core.geometry.index.array.slice()
  assert.ok(draw(3,.59)<near)
  assert.equal(draw(3,.3),0)
  assert.equal(draw(-3,1),near)
  assert.notDeepEqual(core.geometry.index.array,order)
  assert.deepEqual(bake.cards.indices,indices)
  assert.equal(view.stats.triangles,view.stats.cardTriangles+near*2*(N-1))
  view.useSupport(new Uint8Array(supportBytes))
  assert.equal(draw(-3,1),near)
  assert.equal(view.stats.triangles,view.stats.cardTriangles+near*2*N)
  view.useSupport(null)
  assert.equal(draw(-3,1),near)
  assert.equal(view.stats.triangles,view.stats.cardTriangles+near*2*(N-1))
  assert.equal(opaqueCount,0)
  view.update({groom:{...settings(),coverage:150},hairColor:'#cb9163'})
  assert.equal(draw(3,.3),0)
  assert.equal(opaqueCount,indices.length)
  view.update({groom:{...settings(),coverage:0},hairColor:'#cb9163'})
  assert.ok(draw(3,.3)>0)
  assert.equal(opaqueCount,0)
  const parent=new T.Group()
  parent.add(view.mesh);view.dispose()
  assert.equal(parent.children.length,0)
})
