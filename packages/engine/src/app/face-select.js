import {allPresets} from '../head/catalog.ts'
import {select} from './ui.ts'

// Show a saved identity without offering it as a new preset or blend source.
export function faceSelect(label,choices,id,change){
  const field=select(label,choices,id,change)
  if(!Object.hasOwn(choices,id)&&Object.hasOwn(allPresets,id)){
    const saved=new Option(allPresets[id].label+' (saved)',id,false,true)
    saved.hidden=saved.disabled=true
    field.querySelector('select').add(saved)
  }
  return field
}
