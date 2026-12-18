import {starter} from '../content/starter.ts'
import {crossedHands} from '../content/crossed-hands.ts'
import {applyHands,captureHands,sameHands} from '../extremities/hand-presets.ts'
import {deleteHands,listHands,renameHands,saveHands} from '../platform/hand-library.js'
import {digitLibrary} from './digit-library.js'
import {handThumbnail} from './hand-thumbnail.js'
import {stateFor} from './runtime.ts'
import {button} from './ui.ts'

export function handLibrary(ctx){
  const library=digitLibrary(ctx,'hand',{
    items:starter.hands,capture:captureHands,same:sameHands,apply:applyHands,thumbnail:handThumbnail,
    list:listHands,save:saveHands,rename:renameHands,remove:deleteHands
  })
  // The web editor holds the character pack in one browser tab. Park the
  // current project with its undo stack and reuse the same live workspace.
  const open=()=>ctx.task('Opening crossed hands…',()=>{
    const state=crossedHands(stateFor('asian','epic',ctx.library))
    return ctx.replace(state,{newProject:true,tab:'Hands',sub:'Shape'})
  })
  library.append(button('Open crossed hands study',open,'FilePlus2','hand-study',
    'Open the paired pose and close-up lighting in a new project tab'))
  return library
}
