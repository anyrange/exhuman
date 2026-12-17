// Numeric head-only stress sweep. No renderer, server or external I/O.
import {resolveAsset} from '../../services/epic-paths.mjs'
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs'
import assert from 'node:assert/strict'
import {readEpic} from '../../src/epic/archive.js'
import {loadHead} from '../../src/head/index.js'
const read=name=>readFileSync(resolveAsset(new URL('../../public/'+name,import.meta.url)))
const body=await readEpic({bytes:read('epic/form-v1.bin')})
const head=await loadHead(body,{bytes:read('head/model-v1.bin')})
const rest={positions:body.anchor}
const presets=Object.keys(head.nativePresets),expressions=Object.keys(head.expressionPresets).slice(1)
const base=head.apply(rest,{}).head
const fields=['anchor','teeth','eyeLeft','eyeRight','lashes']
const worst=Object.fromEntries(fields.map(key=>[key,{maximumMM:0,setting:''}]))
const cases={}
let index=0
const timings=[]
function run(group,name,settings){
  const expression=expressions[index%expressions.length]
  const preset=presets[index%presets.length]
  const hfVariant=1+(index*53)%head.reliefCount
  const lashes=head.lashes[index%head.lashes.length].id
  const request={preset,hfVariant,expression,lashes,...settings}
  const start=performance.now()
  const m=head.apply(rest,request)
  timings.push(performance.now()-start)
  cases[group]=(cases[group]||0)+1
  for(const key of fields){
    const p=m.head[key],q=base[key]
    let peak=0
    for(let i=0;i<p.length;i+=3){
      const x=p[i]-q[i],y=p[i+1]-q[i+1],z=p[i+2]-q[i+2]
      peak=Math.max(peak,x*x+y*y+z*z)
    }
    const distance=Math.sqrt(peak)*1000
    assert.ok(distance<120,group+' '+name+' '+key+' '+distance+' mm')
    if(distance>worst[key].maximumMM)worst[key]={maximumMM:distance,setting:name,preset,expression:request.expression,hfVariant:request.hfVariant}
  }
  for(const field of head.measure(m))assert.ok(Number.isFinite(field.value)&&field.value>0&&field.value<350,name+' '+field.id)
  for(let i=m.head.anchor.length;i<m.positions.length;i++)if(m.positions[i]!==rest.positions[i])assert.fail('head edit escaped the face')
  index++
}
// Pair all 153 high-frequency surfaces with all 29 template identities and
// six expressions. Avoid repeating the same template for neighbouring tests.
for(let i=1;i<=head.reliefCount;i++)run('relief','relief '+i,{hfVariant:i})
for(const control of head.controls)for(const v of [control.min,control.max]){
  run('semantic',control.id+' '+v,{values:{[control.id]:v}})
}
for(const g of head.gizmos)for(const side of ['min','max']){
  const l=g.limits
  const op={translation:l[side],rotation:l[side+'Rotation'],scale:l[side+'Scale']}
  run('transform',g.id+' '+side,{transforms:{[g.id]:op},symmetry:index%2===0})
}
for(const marker of head.landmarks){
  const v=index%2?7:-7
  run('sculpt',marker.id,{edits:{[marker.id]:[v,-.6*v,.48*v]},symmetry:index%3!==0})
}
for(const c of head.expressions)for(const value of [c.min,c.max])if(value){
  run('expression',c.id+' '+value,{expression:{[c.id]:value}})
}
for(const c of head.teethControls)for(const value of [c.min,c.max]){
  run('tooth',c.id+' '+value,{expression:'teeth',teeth:{variation:1,[c.id]:value}})
}
for(const blendMode of ['both','features','proportions'])for(const g of head.gizmos){
  const blend={[g.id]:[{preset:'ue:Ada',weight:.32},{preset:'ue:Omari',weight:.35},{preset:'ue:Bruce',weight:.44}]}
  run('blend',blendMode+' '+g.id,{blend,blendMode})
}
timings.sort((a,b)=>a-b)
const result={cases,total:index,templates:presets.length,reliefs:head.reliefCount,expressions:expressions.length,worst,medianMS:timings[index>>1],p95MS:timings[Math.floor(index*.95)]}
const dir=new URL('../../output/head/',import.meta.url)
mkdirSync(dir,{recursive:true})
writeFileSync(new URL('stress.json',dir),JSON.stringify(result,null,2)+'\n')
console.log(JSON.stringify(result,null,2))
