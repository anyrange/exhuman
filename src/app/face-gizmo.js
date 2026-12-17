import {Quaternion,Raycaster,Vector3} from 'three'
import {prepareHandle} from '../head/handle-math.js'
import {clamp} from './ui.js'
import epicTables from '../epic/tables.js'
const layout=epicTables['head/handle-layout.json']

const basis=[new Vector3(1,0,0),new Vector3(0,1,0),new Vector3(0,0,1)]
// Source axes X, Z, Y in the Y-up portrait workspace.
const ink=['#ca2600','#2c7eec','#67a900']
const dotAxis=Math.cos(layout.axisDegrees*Math.PI/180)
const dotPlane=Math.cos(layout.planeDegrees*Math.PI/180)
const radius=(layout.ring.inner+layout.ring.outer)*.5
const dimensions=['horizontal','vertical','depth']
const at=(a)=>a.map(x=>x.toFixed(2)).join(',')
const sub=(a,b)=>[a[0]-b[0],a[1]-b[1]]
const add=(a,b,w=1)=>[a[0]+b[0]*w,a[1]+b[1]*w]
const size=a=>Math.hypot(...a)
const title=s=>'<title>'+s+'</title>'
const path=(points,closed=false)=>'M'+points.map(at).join('L')+(closed?'Z':'')

function localSpace(ctx){
  const j=ctx.body.jointNames.indexOf('head'),pose=ctx.model
  return j>=0&&pose.rotations?new Quaternion().fromArray(pose.rotations,4*j)
    .multiply(new Quaternion().fromArray(pose.restRotations,4*j).invert()):new Quaternion()
}
function world(ctx,vertex){
  return new Vector3().fromArray(ctx.model.positions,3*vertex).add(ctx.stage.figure.group.position)
}
function pixels(ctx,point,w,h){
  const p=point.clone().project(ctx.stage.camera)
  return [(1+p.x)*w*.5,(1-p.y)*h*.5]
}
// Use clip-space depth at the current marker on every pointer update.
export function screenMove(ctx,mark,root,down,speed=clamp(ctx.s.head.markerSpeed??.2,.01,1)){
  const camera=ctx.stage.camera
  const {left,top,width:w,height:h}=root.getBoundingClientRect()
  const rotation=localSpace(ctx).invert()
  const total=new Vector3()
  let px=down.clientX,py=down.clientY
  return e=>{
    const depth=world(ctx,mark.vertex).project(camera).z
    const point=(x,y)=>new Vector3(2*(x-left)/w-1,1-2*(y-top)/h,depth).unproject(camera)
    const d=point(e.clientX,e.clientY).sub(point(px,py)).applyQuaternion(rotation)
    if(e.shiftKey){
      const length=d.length()
      d.set(0,0,length*Math.sign(e.clientX-px||py-e.clientY))
    }
    px=e.clientX;py=e.clientY
    return total.addScaledVector(d,1000*speed).toArray()
  }
}
function scene(ctx,mark,w,h){
  const point=world(ctx,mark.vertex),camera=ctx.stage.camera
  const origin=pixels(ctx,point,w,h)
  const unitY=point.clone().project(camera)
  unitY.y+=2/h
  const mpp=unitY.unproject(camera).distanceTo(point)
  const scale=clamp(ctx.s.head.markerSize??1,.1,5)
  const rot=localSpace(ctx)
  const directions=basis.map(v=>v.clone().applyQuaternion(rot))
  // The component adjuster uses projected depth at the pivot. Marker
  // size changes the pick spheres, independently of the transform widget.
  const facing=camera.isOrthographicCamera?camera.getWorldDirection(new Vector3()).negate()
    :new Vector3().setFromMatrixPosition(camera.matrixWorld).sub(point).normalize()
  const view=directions.map(d=>d.dot(facing))
  const project=v=>pixels(ctx,v,w,h)
  function plane(i,u,v,t=0){
    return project(point.clone().addScaledVector(directions[(i+1)%3],mpp*u)
      .addScaledVector(directions[(i+2)%3],mpp*v).addScaledVector(directions[i],mpp*t))
  }
  const sample=(i,len)=>project(point.clone().addScaledVector(directions[i],mpp*len))
  return {origin,scale,view,plane,sample,mpp,rot,point}
}
const sign=d=>d<-.0001?-1:1
const levels=[[-1,-1],[1,-1],[1,1],[-1,1]]
export function handles(ctx,mark,width,height,dragKey){
  const type=ctx.faceTool
  if(!type||type==='screen'||ctx.sub!=='Transform'||ctx.s.head.markerSize===0)return ''
  const {origin:c,view,plane,sample}=scene(ctx,mark,width,height)
  const active=key=>key===dragKey?' active':''
  const hit=(key,d,name)=>'<path data-handle="'+key+'" d="'+d+'" class="face-handle-hit'+active(key)+'">'+title(name)+'</path>'
  let svg='<g class="face-handles">'
  if(type==='scale'){
    const h=layout.boxHalf
    // Keep the control centered on the patch in all views.
    for(let i=0;i<3;i++){
      const points=levels.map(([a,b])=>plane(i,h*a,h*b,h*sign(view[i])))
      svg+='<path class="face-grip'+active('scale')+'" style="fill:'+['#94949a','#ededed','#c0c0c4'][i]+'" d="'+path(points,true)+'" data-handle="scale">'+title('Uniform scale')+'</path>'
    }
  }else if(type==='rotate'){
    for(let i=0;i<3;i++){
      if(ctx.s.head.symmetry&&mark.id===mark.mirror&&i!==0)continue
      const key='r'+i,full=key===dragKey
      if(!full&&Math.abs(view[i])<dotPlane)continue
      const a=full?1:sign(view[(i+1)%3]),b=full?1:sign(view[(i+2)%3])
      const arc=r=>Array.from({length:full?97:25},(_,j)=>{
        const t=j*Math.PI/48
        return plane(i,a*r*Math.cos(t),b*r*Math.sin(t))
      })
      const body=path([...arc(layout.ring.outer),...arc(layout.ring.inner).reverse()],true)
      svg+='<g class="face-part'+active(key)+'"><path class="face-arc" style="fill:'+ink[i]+'" d="'+body+'"/>'+
        hit(key,path(arc(radius),full),'Rotate '+dimensions[i])+'</g>'
    }
  }else{
    const locked=i=>i===0&&ctx.s.head.symmetry&&mark.id===mark.mirror
    const {half,offset}=layout.plane
    for(let i=0;i<3;i++){
      const j=(i+1)%3,k=(i+2)%3
      if(locked(j)||locked(k)||Math.abs(view[i])<dotPlane)continue
      const points=levels.map(([a,b])=>plane(i,offset+half*a,offset+half*b))
      svg+='<path class="face-plane'+active('p'+i)+'" style="stroke:'+ink[i]+';fill:'+ink[i]+'" data-handle="p'+i+'" d="'+path(points,true)+'">'+title('Move in '+dimensions[j]+' and '+dimensions[k])+'</path>'
    }
    const {length,shaft,stemRadius,tipRadius}=layout.arrow
    for(let i=0;i<3;i++){
      if(locked(i)||Math.abs(view[i])>dotAxis)continue
      const key='a'+i,p=sample(i,length),base=sample(i,shaft),axis=sub(p,c)
      const normal=[-axis[1]/size(axis),axis[0]/size(axis)]
      const silhouette=[add(c,normal,stemRadius),add(base,normal,stemRadius),add(base,normal,tipRadius),p,
        add(base,normal,-tipRadius),add(base,normal,-stemRadius),add(c,normal,-stemRadius)]
      svg+='<g class="face-part'+active(key)+'"><path class="face-arrow" style="fill:'+ink[i]+'" d="'+path(silhouette,true)+'"/>'+
        hit(key,path([c,p]),'Move '+dimensions[i])+'</g>'
    }
  }
  return svg+'</g>'
}
export function handleDrag(ctx,root,mark,down,key){
  const {left,top,width,height}=root.getBoundingClientRect()
  const {rot,point,mpp,scale}=scene(ctx,mark,width,height)
  const local=rot.invert()
  const h=ctx.s.head,info=ctx.body.head.transformInfo(h,mark.id)
  const speed=clamp(h.markerSpeed??.2,.01,1)
  const rc=new Raycaster(),camera=ctx.stage.camera
  const vector=i=>new Vector3().setFromMatrixColumn(camera.matrixWorld,i).normalize().applyQuaternion(local)
  function ray(e){
    rc.setFromCamera({x:2*(e.clientX-left)/width-1,y:1-2*(e.clientY-top)/height},camera)
    const r=rc.ray
    r.origin.sub(point).applyQuaternion(local)
    r.direction.applyQuaternion(local).normalize()
    return r
  }
  const solve=prepareHandle(key,info,{speed,limited:h.bounds!==false,size:scale,press:ray(down),
    right:vector(0),up:vector(1),normal:vector(2),radius:radius*mpp,minAxis:0,maxAxis:layout.arrow.length*mpp})
  let started=false
  return e=>{
    if(!started&&Math.hypot(e.clientX-down.clientX,e.clientY-down.clientY)<.2)return
    const change=solve(ray(e))
    if(!change)return
    started=true
    ctx.edit(s=>ctx.setMarker(s,mark,change.field,change.value,'handle'),'drag')
    return true
  }
}
