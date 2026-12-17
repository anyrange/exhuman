import {head as rig,rest,data} from './measure.mjs'
import {anatomy} from '../../src/head/anatomy.js'
import {fitRF,groups} from '../../src/precision/balance/rf.js'
import {folded} from '../../src/precision/solve/step.js'
import {mkdirSync,writeFileSync} from 'node:fs'
const dir='output/face-controls/'
mkdirSync(dir,{recursive:true})
const evalHead=(head,expression)=>rig.apply(rest,{...head,expression}).head
const poses=[{},'blink','smile',{jawOpen:.65}]
const peak=(a,b)=>a.reduce((v,x,i)=>Math.max(v,Math.abs(x-b[i])*1e3),0)
const rows=[],warnings=[]
const controls=['Skeleton','Tissue','Brows','Eyes','Nose','Lips'].flatMap(k=>anatomy[k].filter(c=>!c.groom&&
  (!['Eyes','Nose','Lips'].includes(k)||['innerCanthus','outerCanthus','canthalSpan','alarSpan','nasalDrop','lipSpan'].includes(c.id))))
for(const preset of ['neutral','ue:Aoi','ue:Bruce']){
 const h={preset}
 const base=poses.map(p=>evalHead(h,p))
 for(const {id} of controls)for(const v of [-100,100]){
  const a={[id]:v},q={preset,anatomy:{left:a,right:a}}
  for(const [j,p] of poses.entries()){
   const m=evalHead(q,p)
   if(!m.anchor.every(Number.isFinite)||!m.teeth.every(Number.isFinite))throw Error(id)
   if(folded(data.triangles,base[j].anchor,m.anchor))warnings.push([preset,id,v,j])
  }
 }
}
console.log('Individual controls',controls.length,'pose checks',controls.length*24,'flags',warnings.length,warnings.slice(0,32))
for(const preset of ['neutral',...Object.keys(rig.nativePresets)]){
 const head={preset},base=poses.map(p=>evalHead(head,p))
 const start=performance.now(),r=fitRF({rig,data,head,enabled:new Set(Object.keys(groups))})
 const q=r.at(100)
 const row={preset,initial:r.initial,end:q.rms,browInitial:r.browInitial,browEnd:q.browRms,dentalMM:peak(base[0].teeth,evalHead(q.head,{}).teeth),ms:Math.round(performance.now()-start),
  accepted:[25,50,75,100].map(x=>!!r.at(x)),poses:poses.map((p,i)=>folded(data.triangles,base[i].anchor,evalHead(q.head,p).anchor))}
 console.log(preset,r.initial.toFixed(2),q.rms.toFixed(2),row.dentalMM.toFixed(3),row.accepted,row.poses)
 rows.push(row)
}
writeFileSync(dir+'rf-sweep.json',JSON.stringify({warnings,rows},null,2))

if(warnings.length||rows.some(r=>r.poses.some(Boolean)||r.end>=r.initial||r.browEnd>=r.browInitial||r.dentalMM>.001||!r.accepted.every(Boolean)))throw Error('Review rig-sweep results')
