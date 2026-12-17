import {test} from 'node:test'
import assert from 'node:assert/strict'
import {Vector3} from 'three'
import {cameraForReference} from '../../src/app/reference-camera.js'
import {cameraDefaults,registration,validateReference,registerFace,referenceSlots} from '../../src/app/reference-data.js'

const compose=cameraForReference()
const settings={...cameraDefaults,frame:1.6,pivot:.8}
const close=(a,b)=>assert(Math.abs(a-b)<1e-7,a+' != '+b)
function project(angle,c,point,w=500,h=600,unit=300,x=250,floor=540){
  const p=new Vector3(...point).project(compose(angle,c,w,h,unit,x,floor))
  return [(p.x+1)*w/2,(1-p.y)*h/2]
}
test('all three angles share registration and face the expected way',()=>{
  for(const [angle,pt] of [['Front',[.1,0,0]],['Side',[0,0,-.1]],['Back',[-.1,0,0]]]){
    const [x,y]=project(angle,settings,pt)
    close(x,280);close(y,540)
  }
})
test('the lens changes depth but holds size at the pivot and respects the inspection crop',()=>{
  const c={...settings,ortho:false,x:.12,y:-.05}
  const wide={...c,focal:28}
  for(const lens of [c,wide]){
    const [x,y]=project('Front',lens,[.2,.8,0])
    close(x,346);close(y,315)
  }
  const p=[.2,.9,.3]
  assert(project('Front',wide,p)[0]>project('Front',c,p)[0])
  const rotated={...wide,yaw:8,pitch:14,roll:-2}
  const [x,y]=project('Front',rotated,p)
  const [u,v]=project('Front',rotated,p,1000,740,600,421,835)
  close(u,421+2*(x-250));close(v,835+2*(y-540))
})
test('image registration ignores margins and validates project camera data',()=>{
  const r=registration({x:0,y:.1},{x:.2,y:.9},1.6)
  close(r.height,2);close(r.x,-.4);close(r.y,-.2)
  const item={...r,name:'image',flip:false,camera:settings}
  validateReference(item)
  assert.throws(()=>validateReference({...item,camera:{...settings,roll:Infinity}}))
  assert.throws(()=>registration({x:0,y:.8},{x:0,y:.1},1.6))
})
test('face registration centres the selected eye line and scales to the projected chin',()=>{
  const eye={x:-.17,y:-.08},chin={x:-.1,y:.32}
  const projected={x:-.061,y:.013},base={y:-.099}
  const r=registerFace(eye,chin,projected,base)
  close(r.height,.28)
  close(r.x+eye.x*r.height,projected.x)
  close(r.y-eye.y*r.height,projected.y)
  close(r.y-chin.y*r.height,base.y)
  assert.throws(()=>registerFace(chin,eye,projected,base))
  const item={...r,flip:true,name:'profile'}
  validateReference(item)
  assert.throws(()=>validateReference({...item,rotation:182}))
  assert.equal(new Set(referenceSlots).size,6)
})
test('left and right face references look at opposite profiles and orbit around the local origin',()=>{
  const c={...cameraDefaults,frame:.25,pivot:0}
  for(const ortho of [true,false]){
    const left=project('Left',{...c,ortho},[0,0,.08])
    const right=project('Right',{...c,ortho},[0,0,.08])
    close(left[0],226);close(right[0],274)
    close(left[1],540);close(right[1],540)
  }
})
