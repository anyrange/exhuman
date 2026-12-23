// Where the tests find the character files that the page fetches by URL.
import {existsSync} from 'node:fs'
import {dirname,join,relative,resolve,sep} from 'node:path'
import {fileURLToPath} from 'node:url'
import {assetRoots} from '../../../setup/asset-roots.ts'
import {addonPaths,conversions} from '../../../setup/package-catalog.ts'
import assets from '../../../setup/epic-runtime.json' with {type:'json'}
import tables from '../../../setup/epic-tables.json' with {type:'json'}
import files from '../../../setup/pack-files.json' with {type:'json'}

const roots=assetRoots()
export const epicRoot=roots.pack
const engine=dirname(dirname(dirname(fileURLToPath(import.meta.url))))

function resolver(source,folder,entries){
  const base=join(engine,source),keys=new Set(entries)
  return path=>{
    const absolute=path instanceof URL?fileURLToPath(path):resolve(engine,path)
    const key=relative(base,absolute).split(sep).join('/')
    if(source==='public'&&addonPaths.has(key))return join(epicRoot,addonPaths.get(key))
    return keys.has(key)?join(epicRoot,folder,key):absolute
  }
}
export const resolveAsset=resolver('public','Runtime',assets)
export const resolveTable=resolver('src','Tables',tables)

/** Where an add-on file is: in the pack, or in the store that `exh setup --optional` fills. */
export function addonPath(name){
  const key=addonPaths.get(name)??'Addons/'+name
  if(!Object.hasOwn(files,key))throw Error('Unknown add-on.')
  const packed=join(epicRoot,key),item=Object.values(conversions).find(item=>item.key===key)
  return item&&!existsSync(packed)?join(roots.packages,item.path):packed
}
