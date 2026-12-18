import {digitLibrary} from './digit-library.js'
import {validateHands} from '../extremities/hand-presets.ts'

export const {list:listHands,save:saveHands,rename:renameHands,remove:deleteHands}=digitLibrary('hand',validateHands)
