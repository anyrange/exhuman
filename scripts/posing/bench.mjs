import {resolveAsset} from '../../services/epic-paths.mjs'
import {readFileSync} from 'node:fs'
import {readEpic} from '../../src/epic/archive.js'
import {presets,referenceAngles} from '../../src/epic/index.js'
import {createShape} from '../../src/epic/shape.js'
import {createPoser,createBindCleanup,poseIds,loadPoseSkin} from '../../src/posing/index.js'
const data=await readEpic({bytes:readFileSync(resolveAsset('public/epic/form-v1.bin'))})
data.poseSkin=await loadPoseSkin({bytes:readFileSync(resolveAsset('public/posing/skin-v1.bin'))})
const fit=createShape(data)
console.time('init pose')
const pose=createPoser(data),clean=createBindCleanup(data)
console.timeEnd('init pose')
for(const name of process.argv.slice(2)){
  const raw=fit.fit(presets[name]||{},{extended:true,priorWeight:.09,polish:2,refine:2})
  const rest=clean(raw)
  let d=0,t=0,n=0;for(let i=0;i<raw.positions.length;i+=3){const r=1000*Math.hypot(rest.positions[i]-raw.positions[i],rest.positions[i+2]-raw.positions[i+2]);d=Math.max(d,r);if(data.anchor[i+1]<.1)t=Math.max(t,r);if(r>.05)n++}
  console.log(name,'bind max mm',d.toFixed(3),'toes mm',t.toFixed(3),'over 50µm',n)
  for(const id of poseIds){
    const x=pose(rest,id,{clearance:false})
    const base=x.positions.slice(),j=x.joints.slice()
    const p=pose(rest,id).positions
    let max=0,sum=0,moved=0
    const region={}
    for(let i=0;i<p.length;i+=3){
      const gap=Math.hypot(...p.subarray(i,i+3).map((v,q)=>v-base[i+q]))*1000
      const y=data.anchor[i+1],part=y>1.02?'shoulder':y>.72?'pelvis':'knee'
      if(gap>(region[part]?.gap||.5))region[part]={gap:Math.round(gap),point:Array.from(data.anchor.subarray(i,i+3),v=>Math.round(v*1000))}
      if(gap>.5)moved++
      sum+=gap*gap
      max=Math.max(max,gap)
    }
    let hand=data.jointNames.indexOf('hand_l')*3
    const wrist=Math.hypot(...x.joints.subarray(hand,hand+3).map((v,q)=>v-j[hand+q]))*1000
    if(process.env.SHORT){console.log(id,JSON.stringify(region));continue}
    const times=[]
    for(let r=0;r<20;r++){
      const t=performance.now()
      pose(rest,id)
      times.push(performance.now()-t)
    }
    console.log(id,Math.round(times.sort((a,b)=>a-b)[10]*100)/100,'ms wrist',wrist.toFixed(1),'max',max.toFixed(2),'rms',Math.sqrt(sum/data.vertexCount).toFixed(2),'affected',moved)
  }
}
