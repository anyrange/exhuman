// Evaluate the same local angles, fitted axes, corrective skin and pad finish
// as the editor. Keep the ankle in the fitted rest frame until registration.
import {createPoser} from '../posing/index.js'
import {digitAngles} from './angles.js'
import {createFolds} from './folds.js'
import {createFootContact} from './foot-contact.js'

export function createFootCapture(body,source){
  const rest=source.rest??source
  const solve=createPoser(body)
  const finish=createFolds(body)
  const contact=createFootContact(body)
  let frame
  return {
    pose(digits={}){
      const angles=digitAngles(digits,undefined,'a')
      frame=solve(rest,'a',{angles,reference:true,correctives:true,clearance:false,ground:false})
      finish(frame,digits,{ground:false,rest})
      return frame.positions
    },
    get frame(){return frame},
    contact:contact.apply,pressure:contact.pressure
  }
}
