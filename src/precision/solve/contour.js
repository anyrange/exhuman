import {Euler,Quaternion,Vector3} from 'three'
import {HEAD} from '../../head/archive.js'
import {sliders,step,folded} from './fit.js'
import {skinSamples,point} from './surface.js'

// Probe the projected mesh at strokes traced on a photograph. Each probe
// starts on the target and points into empty space. Intersect projected
// edges, including triangle interiors on either side of a silhouette switch.
export function contourProbe(data,views,marks){
  const t=data.triangles
  function visibleEdges(front){
    // Exclude shoulders. In front the neck sits behind the chin, so
    // measure the lower boundary of a fixed chin patch as a proxy.
    const edges=[],minZ=front ? .096 : .02
    for(let j=0;j<t.length;j+=3){
      if(Math.max(t[j],t[j+1],t[j+2])>=HEAD)continue
      for(let k=0;k<3;k++){
        const a=t[j+k],b=t[j+(k+1)%3]
        if(a<b&&data.anchor[3*a+1]>1.44&&data.anchor[3*a+2]>minZ)edges.push(a,b)
      }
    }
    return edges
  }
  const xy=new Float64Array(HEAD*2),v=new Vector3()
  const probes=views.map(({yaw,pitch,roll,x,y,height},index)=>{
    const edges=visibleEdges(Math.abs(yaw)<.5)
    const rot=new Quaternion().setFromEuler(new Euler(pitch,yaw,roll,'YXZ')).invert()
    const scale=636/height
    const list=marks.filter(m=>m.view===index)
    return (p,errors)=>{
      for(let i=0;i<HEAD;i++){
        v.fromArray(p,3*i).multiplyScalar(1000)
        v.y-=1602;v.z-=55
        v.applyQuaternion(rot)
        xy[2*i]=310+(v.x+x)*scale
        xy[2*i+1]=318-(v.y+y)*scale
      }
      for(const m of list){
        const {x,y,nx,ny}=m
        let best=-Infinity
        for(let j=0;j<edges.length;j+=2){
          const a=2*edges[j],b=2*edges[j+1]
          const u=xy[a]-x,v=xy[a+1]-y,s=xy[b]-x,t=xy[b+1]-y
          const l=v*nx-u*ny,r=t*nx-s*ny
          if((l<0)===(r<0))continue
          const f=l/(l-r),d=(u+(s-u)*f)*nx+(v+(t-v)*f)*ny
          if(d>best)best=d
        }
        errors.push(best)
      }
    }
  })
  return p=>{const errors=[];for(const probe of probes)probe(p,errors);return errors}
}

// Keep the 3D fit as a prior. Reproject after every trial, since the
// visible edge under the chin changes as the throat moves.
export function fitContours({data,pose,head,views,marks,include,iterations=10,penalty=.004}){
  const params=sliders(head,false).filter(c=>include(c.key))
  const start=pose(head),samples=skinSamples(data).filter((s,i)=>i%3===0)
  const ordered=marks.slice().sort((a,b)=>a.view-b.view)
  const probe=contourProbe(data,views,ordered)
  // Discourage corners in each arc by penalizing changes in the unit
  // tangent. End before the lip seam so the lip opening stays independent.
  const curves=[
    [2915,15206,2914,15208,2913,15210,2912,15212,2911,13051,2910,12104,2909,12207,2908,12407,2907,12409,2906],
    [12689,2882,12687,2881,12685,2880,12177,2879,12071,2878,13023,2966,13080,2967,15046,2968,17279,2969,13345,2970,17441]
  ]
  function evaluate(x){
    const h=structuredClone(head)
    x.forEach((v,i)=>{if(v)params[i].set(h,v)})
    const p=pose(h),error=probe(p)
    const residual=error.map((v,i)=>v*ordered[i].weight)
    for(const curve of curves){
      let prev
      for(let i=1;i<curve.length;i++){
        const tangent=point(p,curve[i]).sub(point(p,curve[i-1])).normalize()
        if(prev)residual.push(14*(tangent.z-prev.z),14*(tangent.y-prev.y))
        prev=tangent
      }
    }
    for(const {i,name} of samples){
      const d=point(p,i).sub(point(start,i))
      const w=['Throat','Jaw','Under chin','Chin'].includes(name) ? .27 : .65
      residual.push(d.x*w,d.y*w,d.z*w)
    }
    return {head:h,p,error,residual,loss:residual.reduce((a,b)=>a+b*b,0)+penalty*x.reduce((a,b)=>a+b*b,0)}
  }
  let x=new Float64Array(params.length),state=evaluate(x)
  if(!Number.isFinite(state.loss))throw Error('A contour probe missed the head')
  const initial=state.error,history=[state.loss]
  for(let i=0;i<iterations;i++){
    const cols=params.map(({hi},j)=>{
      const y=x.slice(),d=x[j]+1>hi?-1:1
      y[j]+=d
      return evaluate(y).residual.map((v,k)=>(v-state.residual[k])/d)
    })
    const dx=step(cols,state.residual.map(v=>-v),x,params,penalty)
    let accepted=false
    for(const amount of [1,.5,.25,.125,.0625]){
      const y=x.map((v,j)=>Math.min(params[j].hi,Math.max(params[j].lo,Math.round(2*(v+dx[j]*amount))/2)))
      const next=evaluate(y)
      if(!(next.loss<state.loss)||folded(data.triangles,start,next.p))continue
      x=y;state=next;accepted=true;history.push(state.loss);break
    }
    if(!accepted)break
  }
  const changes=Object.fromEntries(params.map((v,i)=>[v.key,x[i]]))
  return {head:state.head,history,changes,probes:ordered.map((m,i)=>({...m,before:initial[i],after:state.error[i]}))}
}
