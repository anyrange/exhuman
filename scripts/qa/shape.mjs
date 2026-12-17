import {resolveAsset} from '../../services/epic-paths.mjs'
import {loadEpic,presets} from '../../src/epic/index.js'
import {loadPoseSkin} from '../../src/posing/skin.js'
import {readFile} from 'node:fs/promises'
import {fileURLToPath} from 'node:url'
export const read=path=>readFile(resolveAsset(new URL('../../'+path,import.meta.url)))
export async function rig(){
 const [bytes,skin]=await Promise.all([read('public/epic/form-v1.bin'),read('public/posing/skin-v1.bin')])
 const b=await loadEpic({bytes,native:true,poseSkin:await loadPoseSkin({bytes:skin})})
 return b
}
export function measure(model,m,heights){
 const samples=heights.map(y=>[y,900,-900,900,-900])
 const p=m.positions
 for(let i=0;i<model.triangles.length;i+=3){
  const v0=3*model.triangles[i]
  if(Math.abs(model.anchor[v0])>.3||p[v0+1]>1.03||p[v0]<-.06)continue
  for(let e=0;e<3;e++){
   const a=model.triangles[i+e]*3,b=model.triangles[i+(e+1)%3]*3
   const y0=p[a+1]*1000,y1=p[b+1]*1000
   if(y0>=y1)continue
   for(const r of samples)if(r[0]>=y0&&r[0]<y1){
    const t=(r[0]-y0)/(y1-y0)
    const x=(p[a]*(1-t)+p[b]*t)*1000,z=(p[a+2]*(1-t)+p[b+2]*t)*1000
    if(x<0||x>220)continue
    r[1]=Math.min(r[1],x);r[2]=Math.max(r[2],x)
    r[3]=Math.min(r[3],z);r[4]=Math.max(r[4],z)
   }
  }
 }
 return samples.map(([y,a,b,c,d])=>[y,b-a,(a+b)/2,d-c,(c+d)/2])
}
if(fileURLToPath(import.meta.url)===process.argv[1]){
 const b=await rig()
 const pars=JSON.parse(process.argv[2]||'{}')
 const m=b.evaluate({...presets[pars.base||'asian'],...pars.values},'relaxed',{angles:pars.angles})
 console.log(m.values.map(v=>v.toFixed(1)).join(' '))
 const names=['head','neck_01','clavicle_l','upperarm_l','pelvis','thigh_l','calf_l','foot_l','ball_l','calf_r','foot_r']
 for(const key of names) {
  const idx=b.jointNames.indexOf(key)
  console.log(key,[...m.joints.slice(3*idx,3*idx+3)].map(v=>Math.round(1000*v)).join(' '))
 }
 console.log('height,width,center,depth,offset')
 for(const r of measure(b,m,[25,60,100,130,160,200,260,310,360,405,460,510,550,580,640,700,755,790,825,900]))console.log(r.map(Math.round).join(' '))
}
