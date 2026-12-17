import {createLockSolver,lockDt} from '../../src/hair-studio/locks/motion.js'
import {buildFrames} from '../../src/hair-studio/locks/frames.js'
import {followCurlAxes} from '../../src/hair-studio/locks/friction.js'

// Metres in the head-local frame. +X is right and +Z faces the viewer.
// Seven bundles each have their own 24-knot spine. The display fibres below
// never feed extra forces, keyframes or offsets back to those spines.
const N=24,L=7,points=L*N,top=1.43,plane=.06,travel=.15,pitch=.0095
const clamp=(x,a,b)=>Math.max(a,Math.min(x,b))
const {sin,cos,hypot,PI}=Math
function sampleRig(curly){
  const centers=new Float32Array(points*3)
  const holds=new Float32Array(L),radii=new Float32Array(points*2)
  for(let l=0;l<L;l++){
    const u=l/(L-1),side=u*2-1
    const length=(curly ? .242 : .283)+.009*sin(l*2.73)-.008*side*side
    holds[l]=.049+.053*u
    for(let j=0;j<N;j++){
      const station=l*N+j,k=station*3,t=j/(N-1)
      const phase=t*PI*4.5+side*.27,radius=curly ? .014*Math.min(1,t*7) : 0
      const x=(l-3)*pitch*(1+.065*t)+.0015*sin(t*7+l*.9)*t
      const elevation=curly ? .009 : .0004+.026*u*u*(.25+.75*t)
      centers[k]=x+radius*sin(phase)
      centers[k+1]=top-length*t
      centers[k+2]=plane+.008+elevation+radius*.38*cos(phase)
      radii[2*station]=pitch*.68
      radii[2*station+1]=.001
    }
  }
  // Use the editor's curl-axis fit. Each synthetic spine stands in for a
  // bundle of known width, so give its contact envelope that width directly.
  const parent=Uint32Array.from({length:L},(_,i)=>i)
  const frames=buildFrames({cut:curly?'coils':'silk',out:centers,ids:parent,zones:new Uint8Array(L),holds},
    {groups:Array.from(parent,l=>[l]),representatives:parent})
  frames.coreRadii=frames.radii=radii
  return {frames,parent,parentCount:L}
}
function run(rig,friction){
  let dx=0
  const table={
    moving:true,
    gap:(x,y,z)=>z-plane,
    project(p,i,m){p[i+2]=Math.max(p[i+2],plane+m)},
    motion(x,y,z,out,k=0){out[k]=-dx;out[k+1]=out[k+2]=0;return 2}
  }
  const solver=createLockSolver(rig,{friction,wind:0,stiffness:15,damping:22},{contact:table})
  const gravity=[0,0,-5],noSpin={x:0,y:0,z:0}
  function step(i,shift){
    dx=shift
    solver.setContact(table,1)
    solver.step(i*lockDt,0,gravity,noSpin)
  }
  for(let i=-18;i<0;i++)step(i,0)
  const visible=()=>followCurlAxes(rig.frames,solver.positions.slice())
  const rest=visible()
  return (i,shift)=>{
    step(i,shift)
    const p=visible()
    let lag=0
    for(let l=0;l<L;l++){
      const tip=((l+1)*N-1)*3
      lag+=rest[tip]-p[tip]
    }
    return {p,fan:solver.fan.slice(),lag:lag/L}
  }
}
function example(){
  // Only the clamp is prescribed. Bending and sliding come from step().
  return Array.from({length:85},(_,i)=>travel*(.5-.5*cos(PI*clamp((i-4)/34,0,1))))
}

const get=id=>document.getElementById(id)
const surfaces=[get('surface0'),get('surface1')]
let curved=false,guides=false,index=0,path=example(),poses=[],solvers=[],playing=false
let timer=0,drag,started,recorded=false,exampleFrame=true
const colors=['#7a432b','#9e6032','#d29250','#f2ba78','#e6a15e','#ffc67e','#ffdc9e','#ffe3b1','#fff0cd']
// Deterministic fibres keep the two images directly comparable.
let seed=1971
const random=()=>((seed=Math.imul(1664525,seed)+1013904223>>>0)/4294967296)
const fibers=Array.from({length:L},()=>Array.from({length:35},(_,i)=>({
  offset:((i+random())/35-.5)*pitch*1.31,phase:random()*PI*2,
  wobble:.0004+random()*.0013,weight:.00029+random()*.00049,
  dye:Math.floor(random()*colors.length),tip:1-random()**3*.117
})))

function geometry(canvas){
  const w=canvas.clientWidth,h=canvas.clientHeight
  const scale=Math.min(w/.301,(h-52)/.31)
  return {w,h,scale,x:w/2-travel*scale/2,y:29}
}
const basis=new Float32Array(points*2)
function project(p){
  for(let i=0;i<points;i++){
    const k=i*3,a=i%N?k-3:k,b=i%N===N-1?k:k+3
    const dx=p[b]-p[a],dy=p[b+1]-p[a+1]
    const d=Math.max(.00001,hypot(dx,dy))
    basis[i*2]=-dy/d
    basis[i*2+1]=-dx/d
  }
}
function strand(ctx,x,y,scale,{p,fan},l,f){
  const end=f.tip*(N-1)
  let tx,ty
  ctx.beginPath()
  for(let j=0;j<=Math.ceil(end);j++){
    const s=l*N+j,k=s*3,t=j/(N-1)
    const lateral=f.offset*(1+fan[s])+f.wobble*sin(f.phase+t*9)*(.27+.73*t)
    const a=x+(p[k]+basis[2*s]*lateral)*scale
    const b=y+(top-p[k+1]+basis[2*s+1]*lateral)*scale
    if(!j)ctx.moveTo(a,b)
    else if(j>=end)ctx.lineTo(tx+(a-tx)*(end-j+1),ty+(b-ty)*(end-j+1))
    else ctx.quadraticCurveTo(tx,ty,(a+tx)*.5,(b+ty)*.5)
    tx=a;ty=b
  }
  ctx.stroke()
}
function render(canvas,pose,shift){
  const {w,h,scale,x:zero,y}=geometry(canvas)
  const ratio=Math.min(devicePixelRatio||1,2)
  if(canvas.width!==Math.round(w*ratio)||canvas.height!==Math.round(h*ratio)){
    canvas.width=Math.round(w*ratio);canvas.height=Math.round(h*ratio)
  }
  const c=canvas.getContext('2d',{alpha:false})
  c.setTransform(ratio,0,0,ratio,0,0)
  const paper=c.createRadialGradient(w*.5,h*.42,0,w*.5,h*.42,w*.78)
  paper.addColorStop(0,'#262932');paper.addColorStop(1,'#181a21')
  c.fillStyle=paper;c.fillRect(0,0,w,h)
  const grid=.05*scale
  c.lineWidth=1
  c.strokeStyle='#ffffff0f'
  c.beginPath()
  for(let i=zero%grid;i<w;i+=grid){c.moveTo(i,0);c.lineTo(i,h)}
  for(let i=y%grid;i<h;i+=grid){c.moveTo(0,i);c.lineTo(w,i)}
  c.stroke()
  const x=zero+shift*scale
  c.strokeStyle='#f7edcf33';c.setLineDash([3,5])
  c.beginPath();c.moveTo(zero,y);c.lineTo(zero,h-16);c.stroke();c.setLineDash([])
  c.strokeStyle='#888e9c';c.lineWidth=1.4
  c.beginPath();c.moveTo(zero,y);c.lineTo(zero+travel*scale,y)
  for(let i=0;i<=3;i++){const a=zero+i*grid;c.moveTo(a,y-4);c.lineTo(a,y+4)}
  c.stroke()
  c.lineCap='round';c.lineJoin='round'
  project(pose.p)
  if(!guides){
    for(let l=0;l<L;l++){
      c.lineWidth=.0092*scale;c.strokeStyle='#0a09086b'
      strand(c,x+1,y+3,scale,pose,l,{offset:0,wobble:0,phase:0,tip:.96})
    }
  }
  const gradient=colors.map((color,j)=>{
    const g=c.createLinearGradient(0,y,0,y+.295*scale)
    g.addColorStop(0,'#714329')
    g.addColorStop(.18,color)
    g.addColorStop(.33+j*.013,j<3?'#be823e':'#ffe4b8')
    g.addColorStop(.56,color)
    g.addColorStop(.8,color)
    g.addColorStop(1,color+'68')
    return g
  })
  c.globalAlpha=guides ? .22 : .78
  for(let l=0;l<L;l++)for(const f of fibers[l]){
    c.lineWidth=Math.max(.32,f.weight*scale)
    c.strokeStyle=gradient[f.dye]
    strand(c,x,y,scale,pose,l,f)
  }
  c.globalAlpha=1
  if(guides){
    c.lineWidth=Math.max(.65,.0008*scale)
    for(let l=0;l<L;l++){
      c.strokeStyle=l===3?'#fff8cf':'#97ece8'
      c.fillStyle=c.strokeStyle
      const p=pose.p
      for(let j=0;j<N;j++){
        const k=(l*N+j)*3,a=x+scale*p[k],b=y+scale*(top-p[k+1])
        c.beginPath()
        if(j){
          c.moveTo(x+scale*p[k-3],y+scale*(top-p[k-2]))
          c.lineTo(a,b);c.stroke()
        }
        c.beginPath();c.arc(a,b,Math.max(.8,scale*.0014),0,PI*2);c.fill()
      }
    }
  }
  const grip=Math.max(42,.084*scale)
  const metal=c.createLinearGradient(0,y-10,0,y+10)
  metal.addColorStop(0,'#fcf3dc');metal.addColorStop(.47,'#e1ceb0');metal.addColorStop(1,'#bca688')
  c.fillStyle=metal
  c.beginPath();c.roundRect(x-grip/2,y-10,grip,20,6);c.fill()
  c.strokeStyle='#695e4b';c.lineWidth=1.55;c.beginPath()
  for(const a of [-4,0,4]){c.moveTo(x+a,y-4);c.lineTo(x+a,y+4)}
  c.stroke()
  for(const dir of [-1,1]){
    const a=x+dir*(grip/2+10)
    c.strokeStyle='#ede7d2';c.beginPath()
    c.moveTo(a,y-4);c.lineTo(a+dir*4,y);c.lineTo(a,y+4);c.stroke()
  }
}
const distance=v=>(Math.abs(v)<.0005?0:v*100).toFixed(1)+' cm'
function display(i){
  index=clamp(i,0,path.length-1)
  const shift=path[index]
  surfaces.forEach((surface,j)=>{
    const pose=poses[index][j]
    render(surface,pose,shift)
    get('lag'+j).value=distance(pose.lag)
  })
  get('time').max=path.length-1
  get('time').value=index
  get('clock').value=(index*lockDt).toFixed(2)+' / '+((path.length-1)*lockDt).toFixed(2)+' s'
  get('travel').value=distance(shift)
}
function compute(i){
  const dx=i?path[i]-path[i-1]:0
  poses[i]=solvers.map(next=>next(i,dx))
}
function solve(){
  const rig=sampleRig(curved)
  solvers=[run(rig,0),run(rig,100)]
  poses=[]
  for(let i=0;i<path.length;i++)compute(i)
}
function pause(){
  cancelAnimationFrame(timer)
  timer=0;playing=false;drag=null
  get('playIcon').setAttribute('d','M6 3v18l15-9Z')
  get('play').setAttribute('aria-label','Play')
  get('take').textContent=recorded?'Your pull':'Example pull'
}
function play(){
  if(playing){pause();return}
  pause()
  if(exampleFrame||index===path.length-1)display(0)
  exampleFrame=false
  playing=true
  get('playIcon').setAttribute('d','M5 4h5v16H5zm9 0h5v16h-5z')
  get('play').setAttribute('aria-label','Pause')
  started=performance.now()-1000*lockDt*index
  const tick=now=>{
    const i=Math.floor((now-started)/1000/lockDt)
    if(i!==index)display(i)
    if(index===path.length-1)pause()
    else timer=requestAnimationFrame(tick)
  }
  timer=requestAnimationFrame(tick)
}
// A new gesture overwrites the future at the scrubber. Reproduce its exact
// start state by replaying the retained prefix rather than teleporting roots.
const limit=720
function begin(e){
  if(e.button!==0||drag?.release===null)return
  pause()
  const surface=e.currentTarget
  surface.setPointerCapture(e.pointerId)
  if(index>=limit-90)index=0
  path.length=index+1
  solve()
  recorded=true;exampleFrame=false
  const {scale,x}=geometry(surface)
  const coord=event=>(event.clientX-surface.getBoundingClientRect().left-x)/scale
  const offset=coord(e)-path[index]
  drag={pointer:e.pointerId,target:path[index],release:null,coord:event=>clamp(coord(event)-offset,0,travel)}
  started=performance.now()-1000*lockDt*index
  get('take').textContent='Recording pull'
  timer=requestAnimationFrame(record)
}
function record(now){
  const until=Math.min(limit,index+5,Math.floor((now-started)/1000/lockDt))
  while(path.length<=until){
    const last=path.at(-1)
    const shift=last+clamp(drag.target-last,-.011,.011)
    path.push(shift)
    compute(path.length-1)
    if(drag.release!==null&&Math.abs(shift-drag.target)<1e-6&&--drag.release===0)break
  }
  display(path.length-1)
  if(index>=limit||drag.release===0)pause()
  else timer=requestAnimationFrame(record)
}
for(const surface of surfaces){
  surface.onpointerdown=begin
  surface.onpointermove=e=>{if(drag?.pointer===e.pointerId)drag.target=drag.coord(e)}
  surface.onpointerup=e=>{
    if(drag?.pointer!==e.pointerId)return
    drag.target=drag.coord(e)
    drag.release=36
  }
  surface.onlostpointercapture=e=>{if(drag?.pointer===e.pointerId)drag.release=36}
}
get('play').onclick=play
get('reset').onclick=()=>{
  recorded=false;exampleFrame=false;pause();path=example();solve();display(0)
}
get('time').oninput=e=>{exampleFrame=false;pause();display(+e.target.value)}
get('guides').onclick=()=>{
  guides=!guides
  get('guides').setAttribute('aria-pressed',guides)
  display(index)
}
for(const key of ['straight','curl'])get(key).onclick=()=>{
  if((key==='curl')===curved)return
  pause()
  curved=key==='curl'
  get('straight').setAttribute('aria-pressed',!curved)
  get('curl').setAttribute('aria-pressed',curved)
  solve();display(index)
}
document.addEventListener('visibilitychange',()=>{if(document.hidden)pause()})
new ResizeObserver(()=>display(index)).observe(surfaces[0])
solve()
display(30)
