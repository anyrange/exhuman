import {Vector3} from 'three'
import {createNativeBody} from '../../src/epic/native.ts'
import {solveDesign} from '../../src/epic/design.ts'
import {deform} from '../../src/epic/shape.ts'
import {asianPreset} from '../../src/survey/asian.ts'
import {headFrame} from '../../src/head/index.ts'

// The same bind as the body editor, in Face Studio's fixed camera
// frame. The head itself is applied only once, after this rigid + scale fit.
export async function previewBody(data,options){
  const native=await createNativeBody(data,options)
  const {raw}=solveDesign(native,{asian:asianPreset},'asian')
  const p=deform(data,raw)
  const frame=headFrame(data.anchor).multiply(headFrame(p).invert())
  const mid=a=>new Vector3().fromArray(a,9958*3).lerp(new Vector3().fromArray(a,15954*3),.5)
  const offset=mid(data.anchor).sub(mid(p).applyMatrix4(frame))
  const v=new Vector3()
  for(let i=0;i<p.length;i+=3)v.fromArray(p,i).applyMatrix4(frame).add(offset).toArray(p,i)
  return p
}
