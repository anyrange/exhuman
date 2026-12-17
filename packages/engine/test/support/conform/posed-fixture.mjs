// Re-index and decimate a procedural reach before fitting.
// No matching template surface indices are handed to the optimizer.
import {createPoser} from '../../../src/posing/index.js'
import {synthetic} from './fixture.mjs'

export async function articulated(b,amount=1){
  const rest=b.evaluate({},'a',{reference:true}).rest
  const angles={upperarm_r:[45,25,-44],lowerarm_r:[0,0,55],hand_r:[-15,0,12],thigh_l:[18,12,-74],calf_l:[0,0,65]}
  for(const axis of Object.values(angles))for(let i=0;i<3;i++)axis[i]*=amount
  const pose=createPoser(b)(rest,'reach',{angles,amount,clearance:false,reference:true})
  const base=pose.positions.map(x=>x*100)
  const scan=synthetic({base,triangles:b.triangles},{scale:1,offset:0,step:.34,shift:[4.25,2.5,-3.9]})
  return {...scan,options:{jointRotations:pose.rotations,keypoints:scan.keypoints}}
}
