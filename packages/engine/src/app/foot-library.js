import {starter} from '../content/starter.js'
import {applyFeet,captureFeet,sameFeet} from '../extremities/foot-presets.js'
import {deleteFeet,listFeet,renameFeet,saveFeet} from '../platform/foot-library.js'
import {digitLibrary} from './digit-library.js'
import {footThumbnail} from './foot-thumbnail.js'

export function footLibrary(ctx){
  return digitLibrary(ctx,'foot',{
    items:starter.feet,capture:captureFeet,same:sameFeet,apply:applyFeet,thumbnail:footThumbnail,
    list:listFeet,save:saveFeet,rename:renameFeet,remove:deleteFeet
  })
}
