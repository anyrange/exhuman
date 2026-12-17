import {readFileSync} from 'node:fs'
for(const tag of process.argv.slice(2)){
 const samples=JSON.parse(readFileSync('output/rig/'+tag+'.json'))
 for(const [k,jobs] of Object.entries(samples)){
  const sum=arr=>{
    if(!arr.length)return '--'
    const rms=Math.sqrt(arr.reduce((s,v)=>s+v.rms**2*v.n,0)/arr.reduce((s,v)=>s+v.n,0))
    return [rms,Math.max(...arr.map(v=>v.p95)),Math.max(...arr.map(v=>v.max))].map(v=>v.toFixed(3)).join(' ')
  }
  console.log(tag,k,sum([jobs.results.jawOpen]),sum(Object.keys(jobs.results).filter(k=>!k.startsWith('held')&&k!=='neutral').map(k=>jobs.results[k])),sum(Object.keys(jobs.results).filter(k=>k.startsWith('held')).map(k=>jobs.results[k])))
 }
}
