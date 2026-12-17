import assert from 'node:assert/strict'
import test from 'node:test'
import * as T from 'three'
import {wigFit} from '../../src/hair-studio/wig-fit.js'

function openCap({turn=0,units=1,offset=0,wide=false,closed=false}={}){
  const points=[],faces=[]
  const add=(x,y,z,w,h,d,crop)=>{
    const geo=new T.SphereGeometry(1,48,32)
    geo.scale(w,h,d);geo.translate(x,y,z)
    const {position}=geo.attributes,idx=geo.index.array,base=points.length/3
    for(let j=0;j<idx.length;j+=3){
      const a=idx[j]
      if(crop&&position.getY(a)<.7*position.getZ(a)-10)continue
      faces.push(base+a,base+idx[j+1],base+idx[j+2])
    }
    geo.rotateY(Math.PI*turn/180)
    geo.scale(units,units,units)
    geo.translate(offset,offset*2,-offset)
    points.push(...position.array)
  }
  add(0,0,0,97,128,120,!closed)
  if(wide){
    add(-144,-76,-29,46,170,34)
    add(144,-76,-29,46,170,34)
  }
  return {positions:new Float32Array(points),indices:new Uint32Array(faces)}
}

test('loose side sections do not shrink the cap and rotating the mesh preserves the fit',()=>{
  for(const wide of [false,true])for(const turn of [-90,0,90,180]){
    const wig=openCap({turn,wide,units:turn===0?1:.001,offset:turn===0?0:3})
    const points=wig.positions.slice()
    const fit=wigFit(wig)
    assert.ok(fit)
    assert.equal((turn+fit.yaw)%360,0)
    const width=wide?380:194
    assert.ok(Math.abs(fit.scale*2.2/width-1)<.08)
    assert.ok(Math.abs(fit.x)<10&&Math.abs(fit.y)<10&&Math.abs(fit.z-10)<10)
    assert.deepEqual(wig.positions,points)
  }
})

test('ambiguous, degenerate or excessive inputs leave the normal fit controls unchanged',()=>{
  assert.equal(wigFit(openCap({closed:true})),undefined)
  assert.equal(wigFit(openCap({units:0})),undefined)
  const sheet={positions:new Float32Array([0,0,0,1,0,0,1,1,0]),indices:new Uint32Array([0,1,2])}
  assert.equal(wigFit(sheet),undefined)
  const large={...sheet,indices:new Uint32Array(600003)}
  assert.equal(wigFit(large),undefined)
})

test('a detached surface beyond the head does not cause an extreme automatic lift',()=>{
  const {positions,indices}=openCap()
  const n=positions.length/3
  const loose={
    positions:Float32Array.from([...positions,0,248,0,3,246,3,-3,246,3]),
    indices:Uint32Array.from([...indices,n,n+1,n+2])
  }
  assert.equal(wigFit(loose),undefined)
})
