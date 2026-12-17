import {resolveAsset} from '../../services/epic-paths.mjs'
import {strict as assert} from 'node:assert'
import {readFileSync} from 'node:fs'
import {readEpic} from '../../src/epic/archive.js'
import {loadHead} from '../../src/head/index.js'
const body=await readEpic({bytes:readFileSync(resolveAsset('public/epic/form-v1.bin'))})
const h=await loadHead(body,{bytes:readFileSync(resolveAsset('public/head/model-v1.bin'))})
const rest={positions:body.anchor}
let err=0,drift=0
for(const preset of ['neutral',...Object.keys(h.nativePresets)]){
 const base=h.apply(rest,{preset}).positions
 const precision={version:1,points:{3896:[0,2,0,27],4009:[0,0,0,24],4050:[0,0,0,20],7636:[0,0,0,20],9819:[0,0,0,26],7518:[0,0,0,18],7547:[0,0,0,18]}}
 const q={preset,precision}
 const p=h.apply(rest,q).positions
 for(const id of Object.keys(precision.points))for(let i=0;i<3;i++){
  const d=(p[id*3+i]-base[id*3+i])*1000
  if(id==='3896')err=Math.max(err,Math.abs(d-(i===1?2:0)))
  else drift=Math.max(drift,Math.abs(d))
 }
 assert.deepEqual(p.slice(24049*3),base.slice(24049*3))
 assert.deepEqual(h.apply(rest,{preset,precision:{...precision,strength:0}}).positions,base)
 assert.deepEqual(h.apply(rest,JSON.parse(JSON.stringify(q))).positions,p)
 assert(h.apply(rest,{...q,expression:'blink'}).positions.every(Number.isFinite))
 assert.notDeepEqual(h.neutral(q).head,h.neutral({preset}).head)
}
console.log({err,drift})
assert(err<.001&&drift<.001)
