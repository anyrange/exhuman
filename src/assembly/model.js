// Read the writer's finished DNA, including any source layers preserved from
// imports. Every level uses the bind pose, joint list, normals, and weights
// actually stored there. No decimation of the viewport mesh takes place.
import {Reader,directory,descriptor,requireDNA} from '../dna/format.js'

function count(r,max){
  const n=r.u32()
  requireDNA(n<=max,'An array exceeds the expected assembly limits.')
  return n
}
function shorts(r,n=4096){
  return Uint16Array.from({length:count(r,n)},()=>r.u16())
}
function mapping(r){
  const ids=shorts(r,8)
  const lists=Array.from({length:count(r,8)},()=>shorts(r))
  return Array.from(ids,id=>{
    requireDNA(id<lists.length,'Invalid level mapping.')
    return lists[id]
  })
}
function definition(bytes,face){
  const r=new Reader(bytes),joints=mapping(r)
  mapping(r);mapping(r)
  const levels=mapping(r)
  const list=()=>Array.from({length:count(r,4096)},()=>r.text())
  list();list()
  const names=list()
  list();list()
  const meshes=list()
  r.expect(0);r.expect(0)
  const parents=shorts(r),n=names.length
  requireDNA(n===(face?870:342)&&parents.length===n,'Unexpected bind skeleton.')
  requireDNA(levels.length===(face?8:4)&&levels.length===joints.length,'Unexpected number of levels.')
  const translation=r.xyz(n),rotation=r.xyz(n)
  for(let i=1;i<n;i++)requireDNA(parents[i]<i,'Invalid parent in bind pose.')
  r.done()
  return {joints,levels,names,meshes,parents,translation,rotation}
}
function vectors(r,n,max){
  const x=new Float32Array(n*3)
  for(let axis=0;axis<3;axis++){
    if(axis)r.expect(n)
    for(let i=axis;i<x.length;i+=3)x[i]=r.float(max)
  }
  return x
}
function indices(r,n,limit){
  r.expect(n)
  const out=new Uint32Array(n)
  for(let j=0;j<n;j++){
    out[j]=r.u32()
    requireDNA(out[j]<limit,'Vertex layout points outside the mesh.')
  }
  return out
}
function readPart(bytes,name,nJoints){
  const r=new Reader(bytes)
  const points=count(r,60000),position=vectors(r,points,2000)
  const n=count(r,75000),uv=new Float32Array(n*2)
  for(let i=0;i<n;i++)uv[2*i]=r.float()
  r.expect(n)
  for(let i=0;i<n;i++)uv[2*i+1]=r.float()
  const normals=count(r,75000),normal=vectors(r,normals,1.01)
  const size=count(r,80000)
  r.p-=4
  const vertex=indices(r,size,points),texture=indices(r,size,n),direction=indices(r,size,normals)
  const polygons=count(r,125000),storage=new Uint32Array(polygons*6)
  let k=0
  for(let i=0;i<polygons;i++){
    const degree=r.u32(),a=r.u32(),b=r.u32(),c=r.u32()
    requireDNA((degree===3||degree===4)&&a<size&&b<size&&c<size,'Invalid triangle.')
    storage[k++]=a;storage[k++]=b;storage[k++]=c
    if(degree===4){
      const d=r.u32()
      requireDNA(d<size,'Invalid quad.')
      storage[k++]=a;storage[k++]=c;storage[k++]=d
    }
  }
  const limit=r.u16()
  requireDNA(limit>=1&&limit<=16,'Unexpected skin influence limit.')
  r.expect(points)
  const offsets=new Uint32Array(points+1),joints=new Uint16Array(points*limit),weights=new Float32Array(joints.length)
  let next=0,max=0
  for(let i=0;i<points;i++){
    const used=count(r,limit)
    max=Math.max(max,used)
    let sum=0
    for(let j=next;j<next+used;j++){
      weights[j]=r.float(1.01);sum+=weights[j]
      requireDNA(weights[j]>=0,'Invalid skin weight.')
    }
    requireDNA(Math.abs(sum-1)<.002,'Invalid skin influence sum.')
    r.expect(used)
    for(let j=next;j<next+used;j++){
      joints[j]=r.u16()
      requireDNA(joints[j]<nJoints,'Invalid joint binding.')
    }
    next+=used;offsets[i+1]=next
  }
  r.expect(0);r.done()
  return {name,points,position,uv,normal,vertex,texture,direction,polygons,triangles:storage.slice(0,k),
    skin:{max,offsets,joints:joints.slice(0,next),weights:weights.slice(0,next)}}
}
export function readModel(bytes,kind){
  const {layers}=directory(bytes)
  const face=kind==='Head'
  const {name}=descriptor(layers.get('desc').payload,face?8:4)
  const def=definition(layers.get('defn').payload,face)
  const r=new Reader(layers.get('geom').payload)
  r.expect(def.meshes.length)
  const parts=def.meshes.map(()=>r.take(r.u32()))
  r.done()
  const levels=def.levels.map((ids,i)=>{
    const meshes=Array.from(ids,index=>{
      requireDNA(index<parts.length,'A detail level references an invalid mesh.')
      const p=new Reader(parts[index]),points=p.u32()
      return {index,name:def.meshes[index],points}
    })
    return {level:i,joints:def.joints[i],points:meshes.reduce((n,m)=>n+m.points,0),meshes}
  })
  function read(level){
    requireDNA(Number.isInteger(level)&&!!levels[level],'This detail level does not exist.')
    return levels[level].meshes.map(m=>readPart(parts[m.index],m.name,def.names.length))
  }
  return {kind,name,levels,def,read}
}
