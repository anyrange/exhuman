// Keep the initial screen independent of WebGL, character tables and the solver.
import './editor.css'
import {launcher} from './nixie/project-dialogs.js'
import {thankForCoffee} from './nixie/coffee.js'

export function welcome(coffeeThanks=false){
  return new Promise(resolve=>{
    launcher({closed:true,open:choice=>{
      resolve(choice)
      return true
    }})
    if(coffeeThanks)thankForCoffee()
  })
}
