import {SRGBColorSpace,Vector3,WebGLRenderTarget} from 'three'
import {cameraForReference} from '../reference-camera.js'
import {adjusted,sliders} from '../../precision/solve/parameters.js'
import {detect} from './detect.js'
import {irisFractions,refineIris} from './iris-height.js'

// Sample the final camera after registration. Using the same detector on
// both images includes corneal refraction and actual lid/lash occlusion.
export async function fitIris(ctx,state,target,camera,valid,progress){
  const param=sliders(state.head).find(p=>p.key==='irisHeight')
  if(!param||Math.abs(camera?.yaw||0)>15||Math.abs(camera?.pitch||0)>15)return
  const {renderer,figure,scene}=ctx.stage
  const w=640,h=768
  const view=cameraForReference()('Front',camera,w,h,w/.20,w/2,h/2)
  const model=ctx.fitIdentity(false,state)
  const center=new Vector3().fromArray(model.joints,ctx.body.jointNames.indexOf('head')*3)
  center.y+=.052;center.z+=.024
  view.position.add(center).add(figure.group.position)
  view.updateMatrixWorld()
  const surface=new WebGLRenderTarget(w,h,{colorSpace:SRGBColorSpace,samples:4})
  const canvas=Object.assign(document.createElement('canvas'),{width:w,height:h})
  const g=canvas.getContext('2d'),frame=g.createImageData(w,h),buf=new Uint8Array(w*h*4)
  const change=d=>({...state,head:adjusted(state.head,[param],[d])})
  async function read(m){
    const prev=renderer.getRenderTarget()
    try{
      figure.update(m,{...state.look,shade:'studio'})
      renderer.setRenderTarget(surface)
      renderer.clear()
      renderer.render(scene,view)
      renderer.readRenderTargetPixels(surface,0,0,w,h,buf)
    }finally{renderer.setRenderTarget(prev)}
    for(let i=0;i<h;i++)frame.data.set(buf.subarray(4*w*i,4*w*(i+1)),4*w*(h-1-i))
    g.putImageData(frame,0,0)
    return irisFractions(await detect(canvas,true))
  }
  try{
    await progress('Measuring iris position',true)
    const before=await read(model)
    if(!before)return
    const result=await refineIris(target,before,param,async d=>{
      await progress('Fitting iris position',true)
      const candidate=change(d),m=ctx.fitIdentity(false,candidate)
      if(valid(candidate,m))return read(m)
    })
    if(result)return {state:change(result.delta),result}
  }finally{surface.dispose()}
}
