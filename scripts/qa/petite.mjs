import {rig} from './shape.mjs'
const b=await rig()
const {values={},detail={},key='asian'}=JSON.parse(process.argv[2]||'{}')
const config={...b.presets[key],...values}
const m=b.evaluate(config,'study',{detail})
const p=m.restPositions
console.log(config)
console.log(m.values.map(v=>v.toFixed(1)).join(' '))
console.log('max raw',Math.max(...m.raw.map(Math.abs)).toFixed(2))
const j=name=>Array.from(m.restJoints.subarray(b.jointNames.indexOf(name)*3,b.jointNames.indexOf(name)*3+3)).map(v=>v*1000)
const d=(p,q)=>Math.hypot(...p.map((v,i)=>v-q[i]))
const v=i=>[p[3*i],p[i*3+1],p[i*3+2]].map(x=>1000*x)
const foot=j('foot_l'),ball=j('ball_l'),mx=ball[0]-foot[0],mz=ball[2]-foot[2],mag=Math.hypot(mx,mz)
const fp=[],head=[],hand=[],shoulder=[]
for(let i=0;i<b.vertexCount;i++){
 const x=b.anchor[3*i],y=b.anchor[3*i+1],z=b.anchor[3*i+2]
 if(x>0&&y<.09)fp.push(v(i))
 if(y>1.479&&z>.062)head.push(v(i))
 if(x>.425&&y<1.025&&z>.121&&b.regions.hand[i]>.6)hand.push(v(i))
 if(y>1.37&&y<1.445&&x>.115&&x<.205)shoulder.push(v(i))
}
const height=(p,k)=>Math.max(...p.map(v=>v[k]))-Math.min(...p.map(v=>v[k]))
const len=fp.map(([x,y,z])=>[(mx*x+mz*z)/mag,y,(mz*x-mx*z)/mag])
function metrics(p){return p.map(v=>+v.toFixed(1))}
console.log('Foot L, B',metrics([height(len,0),height(len,2)]))
const wrist=j('hand_l')
console.log('wrist to tip, arm, forearm', metrics([Math.max(...hand.map(x=>d(x,wrist))),d(j('upperarm_l'),j('lowerarm_l')),d(j('lowerarm_l'),wrist)]))
console.log('shoulder joint, contour distances',metrics([j('upperarm_l')[0]*2,...b.contours[21].vertex.map(i=>v(i)[0])]))
console.log('y: waist,pelvis,knee,ankle,chin top',metrics([v(b.contours[4].vertex[0])[1],j('thigh_l')[1],j('calf_l')[1],foot[1],Math.min(...head.map(p=>p[1])),m.stature*10]))
console.log('head height',m.stature*10-Math.min(...head.map(p=>p[1])))
for(const i of [14,15,16,21]){const [a,c]=[v(b.contours[i].vertex[0]),v(b.contours[i].vertex.at(-1))];console.log(i,metrics(a),metrics(c),d(a,c).toFixed(1))}
console.log('shoulder to wrist',metrics([d(v(b.contours[15].vertex[0]),wrist)]))
