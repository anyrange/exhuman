// Synthetic surface with known ground truth, independent of any human scan.
// Deform coordinates analytically, then replace groups of vertices by voxel
// centroids. The resulting topology has neither a matching vertex count nor
// a transferable index order. No materials or photographs are needed.
import {customKeypoints} from '../../../src/conform/custom/presets.js'
const bell=(v,s)=>Math.exp(-v*v/(s*s))
export function synthetic(b,{step=0.47,shift=[3.7,-1.15,2.8],scale=0.914,kind='combined',offset=1,faceShape=0,tilt=false}={}){
  const p=b.base,t=b.triangles,q=new Float32Array(p.length)
  const ids=new Int32Array(p.length/3).fill(-1),voxels=new Map(),a=[],tri=[],count=[]
  for(let i=0;i<p.length;i+=3){
    const x=p[i],y=p[i+1],z=p[i+2],side=Math.sign(x)
    const torso=bell(x,25)*bell(y-112,31),leg=bell(y-49,15)
    const arm=bell(Math.abs(x)-48,16)*bell(y-97,31)
    q[i]=shift[0]+scale*(x+offset*(0.071*x*torso+side*0.6*leg+side*1.7*arm))
    q[i+1]=shift[1]+scale*(y+offset*(bell(y-84,34)*2.7-2.1*arm))
    q[i+2]=shift[2]+scale*(z+offset*(z*0.12*torso+1.7*leg-2*arm))
    if(faceShape){
      const w=faceShape*scale
      const nose=bell(x,1.9)*bell(y-157.7,2.2)*bell(z-13.8,2.3)
      const jaw=bell(x,6.7)*bell(y-151,3.1)*bell(z-9.8,6)
      const brow=bell(Math.abs(x)-3.5,2.6)*bell(y-162,1.8)*bell(z-11,4)
      q[i]-=w*x*(0.135*jaw+0.095*nose)
      q[i+1]+=w*(0.52*brow-0.43*jaw+0.26*nose)
      q[i+2]+=w*(0.64*nose+0.32*brow+0.25*jaw)
    }
  }
  if(tilt){
    // Three independent rigid rotations around an offset facial pivot.
    for(const [a,c,angle] of [[0,2,0.31],[1,2,0.15],[0,1,-0.11]]){
      const cosine=Math.cos(angle),sine=Math.sin(angle),pivot=[1,145,6]
      for(let i=0;i<q.length;i+=3){
        const x=q[i+a]-pivot[a],y=q[i+c]-pivot[c]
        q[i+a]=pivot[a]+cosine*x-sine*y
        q[i+c]=pivot[c]+sine*x+cosine*y
      }
    }
  }
  const tag=i=>kind==='body'?i>=24049:kind==='head'?i<24049:true
  const get=i=>{
    if(ids[i]>=0)return ids[i]
    const x=q[3*i],y=q[3*i+1],z=q[3*i+2]
    const key=step?[x,y,z].map(v=>Math.round(v/step)).join(','):i
    let j=voxels.get(key)
    if(j===undefined){j=count.length;voxels.set(key,j);count.push(0);a.push(0,0,0)}
    a[3*j]+=x;a[3*j+1]+=y;a[3*j+2]+=z;++count[j]
    return ids[i]=j
  }
  for(let i=t.length-3;i>=0;i-=3){
    if(!tag(t[i])||!tag(t[i+1])||!tag(t[i+2]))continue
    const u=get(t[i]),v=get(t[i+1]),w=get(t[i+2])
    if(u!==v&&v!==w&&u!==w)tri.push(u,v,w)
  }
  const positions=Float32Array.from(a,(v,i)=>v/count[Math.floor(i/3)])
  const keypoints=customKeypoints.filter(k=>tag(k.index)&&(k.region!=='head'||faceShape||kind==='head')).map(({index})=>({index,position:Array.from(q.slice(3*index,3*index+3))}))
  return {positions,triangles:Int32Array.from(tri),truth:q,ids,keypoints}
}
export function knownError(x,y,first=0){
  let s=0,max=0
  for(let i=first*3;i<x.length;i+=3){
    const d=(x[i]-y[i])**2+(x[i+1]-y[i+1])**2+(x[i+2]-y[i+2])**2
    s+=d;max=Math.max(max,d)
  }
  return {rmsMm:Math.sqrt(s/(x.length/3-first))*10,maxMm:10*Math.sqrt(max)}
}
