import {resolveAsset} from '../../services/epic-paths.mjs'
import {previewBody} from '../../src/precision/preview-body.js'
import {readFileSync as read} from 'node:fs'
import {readEpic} from '../../src/epic/archive.js'
import {loadHead} from '../../src/head/index.js'
export const data=await readEpic({bytes:read(resolveAsset('public/epic/form-v1.bin'))})
export const head=await loadHead(data,{bytes:read(resolveAsset('public/head/model-v1.bin'))})
export const rest={positions:data.anchor}
export const pose=opts=>head.apply(rest,opts).positions
export async function portraitPose(doc){
 const positions=doc.previewBody==='asian'?await previewBody(data):data.anchor
 return opts=>head.apply({positions},opts).positions
}
export const get=(a,v)=>[a[3*v]*1000,a[3*v+1]*1000-1602,a[3*v+2]*1000-55]
if(process.argv[1]?.endsWith('/measure.mjs')){
 for(const id of ['ue:Aoi','ue:Sook-ja','ue:Aera']){
 const p=pose({preset:id,expression:{smile:.52}})
 console.log(id)
 for(const v of [3896,4009,4050,7636,5117,5120,5118,2935,17088,11424,17148,6135,12104,12071,12691,16958,5542,10985,5339,5111,9921,2949,4384,22111,8143,3733,6155,6405,3667,3121])console.log(v,...get(p,v).map(n=>n.toFixed(1)))
 }
}
