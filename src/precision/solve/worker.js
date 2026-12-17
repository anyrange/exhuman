import {readRuntime} from '../../epic/package-reader.js'
import {readGLB,readOBJ} from '../../conform/geometry.js'
import {readEpic} from '../../epic/archive.js'
import {loadHead} from '../../head/index.js'
import {previewBody} from '../preview-body.js'
import {prepare,register,targetSurface} from './surface.js'
import {fitSurface} from './fit.js'

// Render the exact registration projection locally. No GLB material or
// executable content is loaded. The preview canvas belongs to this worker.
function overview(g){
  const p=g.attributes.position.array,t=g.index.array
  const depth=new Float32Array(900*900).fill(-Infinity)
  const rgba=new Uint8ClampedArray(depth.length*4)
  for(let i=0;i<t.length;i+=3){
    const a=t[i]*3,b=t[i+1]*3,c=t[i+2]*3
    const x=449.5+.9*p[a],y=449.5-.9*p[a+1]
    const u=.9*(p[b]-p[a]),v=-.9*(p[b+1]-p[a+1]),w=.9*(p[c]-p[a]),h=-.9*(p[c+1]-p[a+1])
    const det=u*h-v*w
    if(Math.abs(det)<1e-8)continue
    const endX=Math.min(899,x+Math.max(0,u,w)),endY=Math.min(899,y+Math.max(0,v,h))
    const startX=Math.max(0,Math.ceil(x+Math.min(0,u,w))),startY=Math.max(0,Math.ceil(y+Math.min(0,v,h)))
    for(let j=startY;j<=endY;j++)for(let k=startX;k<=endX;k++){
      const s=((k-x)*h-(j-y)*w)/det,r=((j-y)*u-(k-x)*v)/det
      if(s>=0&&r>=0&&s+r<=1){
        const id=900*j+k,z=p[a+2]*(1-r-s)+p[b+2]*s+p[c+2]*r
        if(z>depth[id])depth[id]=z
      }
    }
  }
  for(let i=0;i<depth.length;i++){
    if(!Number.isFinite(depth[i]))continue
    const x=depth[i+1]-depth[i-1],y=depth[i+900]-depth[i-900]
    const lum=80+140*((2+.4*x+.5*y)/Math.hypot(2,x,y)||0)
    rgba.set([lum,lum,lum,255],4*i)
  }
  return rgba
}
let g
const say=message=>postMessage({message})
onmessage=async({data:{file,base,points,doc,turn,direct,fitBite}})=>{
  try{
    if(file){
      globalThis.conformRoot=base
      say('Reading triangles…')
      const bytes=new Uint8Array(await file.arrayBuffer())
      g=prepare(bytes[0]===103?readGLB(bytes,{scan:true}):readOBJ(bytes))
    }
    if(!points){
      if(turn){g=prepare({positions:g.attributes.position.array,triangles:g.index.array},turn)}
      const rgba=overview(g)
      postMessage({rgba},[rgba.buffer])
      return
    }
    say('Loading the face rig…')
    const data=await readEpic({bytes:await readRuntime('epic/form-v1.bin')})
    const head=await loadHead(data,{bytes:await readRuntime('head/model-v1.bin')})
    if(!head.hasIdentity(doc.head.preset))throw Error('Select a built-in identity before fitting.')
    if(direct)await head.enableCreator()
    const positions=doc.restPositions??(doc.previewBody==='asian'?await previewBody(data):data.anchor)
    const pose=settings=>head.apply({positions},settings).positions
    const registration=await register(g,pose(doc.head),points)
    say('Indexing the aligned face…')
    const bvh=targetSurface(g,registration)
    const fit=fitSurface({data,pose,head:doc.head,bvh,fitBite,rig:head,onStep:entry=>postMessage({entry})})
    postMessage({fit,rms:registration.rms})
  }catch(e){postMessage({error:e.message})}
}
