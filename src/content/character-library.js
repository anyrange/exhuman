import {libraryItems} from '../../services/content-catalog.mjs'
import files from '../../services/pack-files.json' with {type:'json'}
import {libraryStatus,requestContentFile} from '../platform/content.js'
import {nativePack,packageStatus} from '../platform/packages.js'
import {web} from '../platform/host.js'
import {digest} from '../platform/web/projects.js'

export const facePackages=libraryItems.filter(item=>item.kind==='face')
export const hairPackages=libraryItems.filter(item=>item.kind==='hairstyle')

export async function installed(item,signal){
  if(web&&!nativePack()){
    const data=await packageStatus(signal)
    return data?.groups?.[item.id]?.missing.length===0
  }
  return await libraryStatus(item,signal)==='installed'
}

// Older Companions can serve a newly published revision by manifest and
// index. Pin the response in the browser before handing it to either decoder.
export async function verifiedFile(key,bytes){
  const record=files[key]
  if(!record||record.bytes!==bytes.byteLength||record.sha256!==await digest(bytes))
    throw Error('Library file failed verification. Check Packages.')
  return bytes
}

export async function readLibraryFile(key,signal){
  const response=web&&!nativePack()?
    await fetch((import.meta.env.BASE_URL||'./')+key.slice('Addons/'.length),{mode:'same-origin',redirect:'error',cache:'no-store',signal}):
    await requestContentFile(key,signal)
  if(!response.ok)throw Error('Library file unavailable. Check Packages.')
  return verifiedFile(key,await response.arrayBuffer())
}

export function faceRecipe(item,bytes){
  const data=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes))
  if(data?.format!=='humanoit-face-1'||data.id!==item.id||data.version!==item.version||data.head?.preset!=='neutral')
    throw Error('Face preset does not match its package.')
  return {head:data.head,look:data.look,lighting:data.lighting}
}
