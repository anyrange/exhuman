import {homedir} from 'node:os'
import {dirname,join,relative,resolve,sep} from 'node:path'
import {fileURLToPath} from 'node:url'
import {addonPaths} from './package-catalog.mjs'
import assets from './epic-runtime.json' with {type:'json'}
import tables from './epic-tables.json' with {type:'json'}

export const modelRoot=process.env.HUMANOIT_PACKAGES_ROOT||join(homedir(),'Humanoit','PrivateAssets','Packages')
export const epicRoot=process.env.HUMANOIT_EPIC_ROOT||join(homedir(),'Humanoit','PrivateAssets','Epic')
const root=join(dirname(dirname(fileURLToPath(import.meta.url))),'engine')
function resolver(source,folder,entries){
  const base=join(root,source),keys=new Set(entries)
  return path=>{
    const absolute=path instanceof URL?fileURLToPath(path):resolve(root,path)
    const key=relative(base,absolute).split(sep).join('/')
    if(source==='public'&&addonPaths.has(key))return join(epicRoot,addonPaths.get(key))
    return keys.has(key)?join(epicRoot,folder,key):absolute
  }
}
export const resolveAsset=resolver('public','Runtime',assets)
export const resolveTable=resolver('src','Tables',tables)
