import assert from 'node:assert/strict'
import test from 'node:test'
import {Vector3,Ray} from 'three'
import {enableHandleMath,prepareHandle} from '../../src/head/handle-math.js'
await enableHandleMath()
const info={origin:[.25,156.5,8.75],translation:[0,0,0],min:[-10,-10,-10],max:[10,10,10],
  rotation:[0,0,0],minRotation:[-8,-8,-8],maxRotation:[8,8,8],scale:1,minScale:.85,maxScale:1.15}
const axes=[new Vector3(1,0,0),new Vector3(0,1,0),new Vector3(0,0,1)]
const [right,up,normal]=axes
const frame={right,up,normal,size:1,speed:.2,radius:.02,minAxis:.001,maxAxis:.04}
const close=(x,y,eps=.0002)=>assert.ok(Math.abs(x-y)<=eps,x+' vs '+y)
const equal=(p,q,eps)=>p.forEach((v,i)=>close(v,q[i],eps))
const ray=(origin,point)=>new Ray(origin,point.clone().sub(origin).normalize())
const origin=new Vector3(.22,.25,.44)
const polar=(i,angle)=>new Vector3().addScaledVector(axes[(i+1)%3],.02*Math.cos(angle)).addScaledVector(axes[(i+2)%3],.02*Math.sin(angle))

test('oblique camera rays recover 3D axis distance and two independent plane movements',()=>{
  for(const eye of [origin,new Vector3(-.18,-.26,-.58),new Vector3(.51,.1,.19)]){
    for(const [i,axis] of axes.entries()){
      const start=axis.clone().multiplyScalar(.015)
      const end=start.clone().addScaledVector(axis,.025)
      const drag=prepareHandle('a'+i,info,{...frame,press:ray(eye,start)})
      equal(drag(ray(eye,end)).value,axis.clone().multiplyScalar(5).toArray())
      equal(drag(ray(eye,start)).value,[0,0,0])
      const a=axes[(i+1)%3],b=axes[(i+2)%3]
      const s=a.clone().add(b).multiplyScalar(.008)
      const d=a.clone().multiplyScalar(.02).addScaledVector(b,-.015)
      const plane=prepareHandle('p'+i,info,{...frame,press:ray(eye,s)})
      equal(plane(ray(eye,s.clone().add(d))).value,d.multiplyScalar(200).toArray())
    }
  }
})
test('angles, handedness and the soft extension use the correct axis for each ring',()=>{
  for(const [i,axis] of axes.entries()){
    const rotate=prepareHandle('r'+i,info,{...frame,press:ray(origin,polar(i,0))})
    for(const degrees of [22,-22,60,-60,0]){
      const result=rotate(ray(origin,polar(i,degrees*Math.PI/180)))
      const ideal=degrees*.2
      const limit=Math.min(8,Math.max(-8,ideal))
      const theta=limit+Math.tanh((ideal-limit)*.2)
      equal(result.value,axis.clone().multiplyScalar(theta).toArray())
    }
  }
})
test('scale uses the camera plane distance regardless of marker radius or speed',()=>{
  for(const size of [.05,.25,1,5]){
    const resize=prepareHandle('scale',info,{...frame,size,speed:1,press:ray(origin,new Vector3())})
    close(resize(ray(origin,new Vector3(.02,.01,0))).value,1.06)
    close(resize(ray(origin,new Vector3(.45,0,0))).value,info.maxScale)
    close(resize(ray(origin,new Vector3(0,-.45,0))).value,info.minScale)
    close(resize(ray(origin,new Vector3())).value,1)
  }
})
test('soft position limits use centimetres and invalid intersections leave the last value intact',()=>{
  const press=ray(origin,new Vector3(.01,0,0))
  const axis=prepareHandle('a0',info,{...frame,press})
  close(axis(ray(origin,new Vector3(.11,0,0))).value[0],10+10*Math.tanh(.2))
  const plane=prepareHandle('p2',info,{...frame,press})
  assert.equal(plane(new Ray(origin,right)),undefined)
  assert.equal(plane(new Ray(origin,normal)),undefined)
  equal(plane(press).value,[0,0,0])
})
test('off-centre grabs keep the press frame when the viewport reuses its ray',()=>{
  const state={...info,translation:[2,3,4],rotation:[1,2,3]}
  const press=ray(origin,new Vector3(.01,0,0))
  const axis=prepareHandle('a1',state,{...frame,press,limited:false,speed:1})
  const ring=prepareHandle('r2',state,{...frame,press,limited:false})
  press.copy(ray(origin,new Vector3(.02,.015,.04)))
  equal(axis(press).value,[2,-3.18787,4])
  press.copy(ray(origin,new Vector3(.02,0,0)))
  equal(ring(press).value,[1,2,2.20045])
  press.copy(ray(origin,new Vector3(.01,0,0)))
  equal(axis(press).value,state.translation)
  equal(ring(press).value,state.rotation)
})
test('large ring turns are limited before conversion to an Euler component',()=>{
  const options={...frame,speed:1,press:ray(origin,polar(2,0))}
  const target=ray(origin,polar(2,179*Math.PI/180))
  equal(prepareHandle('r2',info,options)(target).value,[0,0,9])
  equal(prepareHandle('r2',info,{...options,limited:false})(target).value,[0,0,1])
})
test('unbounded scale still has positive limits and ignores invalid rays',()=>{
  const resize=prepareHandle('scale',info,{...frame,limited:false,press:ray(origin,new Vector3())})
  close(resize(ray(origin,new Vector3(-.8,0,0))).value,.05)
  close(resize(ray(origin,new Vector3(0,3,0))).value,5)
  assert.equal(resize(new Ray(origin,right)),undefined)
})
