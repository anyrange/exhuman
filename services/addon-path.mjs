import {mkdirSync} from 'node:fs'
import {dirname,join} from 'node:path'
import {epicRoot} from './epic-paths.mjs'
import {addonPaths} from './package-catalog.mjs'
import files from './pack-files.json' with {type:'json'}

export function addonPath(name){
  const key=addonPaths.get(name)??'Addons/'+name
  if(!Object.hasOwn(files,key))throw Error('Unknown add-on.')
  return join(epicRoot,key)
}
export function addonOutput(name){
  const file=addonPath(name)
  mkdirSync(dirname(file),{recursive:true,mode:0o700})
  return file
}
