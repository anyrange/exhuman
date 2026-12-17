import {rig} from './shape.mjs'
const b=await rig()
const {targets={},detail={},pose='study',angles={}}=JSON.parse(process.argv[2]||'{}')
const m=b.evaluate({...b.presets.asian,...targets},pose,{detail,angles})
const B=name=>[...m.joints.slice(b.jointNames.indexOf(name)*3,b.jointNames.indexOf(name)*3+3)].map(x=>Math.round(x*1000))
for(const key of ['head','neck_01','spine_04','spine_05','clavicle_l','upperarm_l','lowerarm_l','hand_l','middle_01_l','middle_03_l','thigh_l','calf_l','foot_l','ball_l'])console.log(key,B(key).join(','))
console.log('Arm slices (mm)  y | centre x/z | width/depth')
const p=m.positions
for(let h=1300;h>=735;h-=25){
 let left=1e4,right=-1e4,near=-1e4,far=1e4
 for(let i=0;i<b.triangles.length;i+=3){
  const j=b.triangles[i]
  if(b.anchor[3*j]<.125||b.anchor[3*j+1]<.812||b.anchor[3*j]<.20&&b.anchor[3*j+1]<1.23)continue
  for(let e=0;e<3;e++){
   const a=3*b.triangles[i+e],c=3*b.triangles[i+(e+1)%3]
   const h0=p[a+1]*1e3,h1=p[c+1]*1e3
   if(h0>h||h1<=h)continue
   const t=(h-h0)/(h1-h0)
   const x=(p[a]+t*(p[c]-p[a]))*1000,z=(p[a+2]+t*(p[c+2]-p[a+2]))*1000
   left=Math.min(left,x);right=Math.max(right,x);near=Math.max(near,z);far=Math.min(far,z)
  }
 }
 if(right>0)console.log([h,(left+right)/2,(near+far)/2,right-left,near-far].map(Math.round).join(' '))
}
