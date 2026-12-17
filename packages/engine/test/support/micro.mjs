// Offline synthesis of seamless skin microrelief, no scans or external assets.
// 51.2 mm square, 50 µm / texel. Heights are in texels. Store normal slopes
// and their mean squared length so mipmaps can retain unresolved variance.
import {writeFileSync} from 'node:fs'
import {random} from '../../src/portrait/surface.js'
const N=1024,rand=random(912811)
const height=new Float32Array(N*N),cavity=new Float32Array(N*N)
const index=(x,y)=>(x&(N-1))+N*(y&(N-1))
const lerp=(a,b,t)=>a+t*(b-a)
const curve=t=>t*t*(3-2*t)
function noise(n){
  const points=Float32Array.from({length:n*n},()=>rand()-.5)
  const read=(i,j)=>points[(i+n)%n+n*((j+n)%n)]
  return (x,y)=>{
    const u=x*n/N,v=y*n/N,i=Math.floor(u),j=Math.floor(v),a=curve(u-i),b=curve(v-j)
    return lerp(lerp(read(i,j),read(i+1,j),a),lerp(read(i,j+1),read(i+1,j+1),a),b)
  }
}
// Broken furrows between irregular skin islands, with directional stretch
// and independent domain warps to avoid a uniform honeycomb.
function furrows(nx,ny,width,depth){
  const grid=Array.from({length:nx*ny},()=>[.02+.96*rand(),.02+.96*rand(),.22+.78*rand()])
  const sx=N/nx,sy=N/ny,ox=noise(17),oy=noise(19),grain=noise(126)
  for(let y=0;y<N;y++)for(let x=0;x<N;x++){
    const u=x+24*ox(x,y)+1.2*grain(x,y),v=y+15*oy(x,y)+1.5*grain(y,x)
    const cx=Math.floor(u/sx),cy=Math.floor(v/sy)
    let a=Infinity,b=Infinity,weight=0
    for(let j=cy-1;j<=cy+1;j++)for(let i=cx-1;i<=cx+1;i++){
      const point=grid[(i+nx)%nx+nx*((j+ny)%ny)]
      const d=((i+point[0])*sx-u)**2+((j+point[1])*sy-v)**2
      if(d<a){b=a;a=d;weight=point[2]}
      else if(d<b)b=d
    }
    const dist=(Math.sqrt(b)-Math.sqrt(a))/width
    const cut=Math.exp(-dist*dist)*weight
    const k=index(x,y)
    height[k]-=depth*cut
    cavity[k]+=.93*depth*cut
  }
}
furrows(66,98,2.8,.165)
furrows(141,117,1.65,.068)
const field=noise(46),coarse=noise(19),fine=noise(208),bands=noise(86)
for(let y=0;y<N;y++)for(let x=0;x<N;x++){
  const k=index(x,y)
  height[k]+=.19*field(x,y)+.155*bands(x,y)+.09*fine(x,y)+.027*(rand()-.5)
}
// Offset depressions, an asymmetric raised lip and soft surrounding basin.
for(let i=0;i<12400;i++){
  const px=rand()*N,py=rand()*N
  const scale=1+.58*field(px,py)+.51*coarse(px,py)
  const r=(1.08+2.09*rand()**2)*scale,stretch=.83+.87*rand()
  const depth=(.19+.64*rand())*Math.sqrt(r/2)
  const angle=1.11+1.8*coarse(px,py)+.76*(rand()-.5),c=Math.cos(angle),s=Math.sin(angle)
  const radius=Math.ceil(2.65*r)
  for(let j=-radius;j<=radius;j++)for(let l=-radius;l<=radius;l++){
    const x=Math.round(px)+l,y=Math.round(py)+j,dx=x-px,dy=y-py
    const u=(dx*c+dy*s)/r,v=(dy*c-dx*s)*stretch/r
    const d=Math.sqrt(u*u+v*v),k=index(x,y)
    const pit=Math.exp(-1.75*d*d),rim=Math.exp(-(((d-1.13)*2.3)**2))
    height[k]+=depth*(rim*(.13+.055*v)-pit-.077*Math.exp(-.41*d*d))
    cavity[k]+=depth*(1.79*pit+.17*Math.exp(-.36*d*d)-.12*rim)
  }
}
const bytes=Buffer.alloc(N*N*4)
const byte=x=>Math.min(255,Math.max(0,Math.round(x)))
let moment=0,mean=0
for(let y=0;y<N;y++)for(let x=0;x<N;x++){
  const k=index(x,y)
  const a=(height[index(x+1,y)]-height[index(x-1,y)])*.5
  const b=(height[index(x,y+1)]-height[index(x,y-1)])*.5
  bytes[k*4]=byte(128+255*a)
  bytes[k*4+1]=byte(128+255*b)
  bytes[k*4+2]=byte(255*cavity[k])
  bytes[k*4+3]=byte(1020*(a*a+b*b))
  moment+=bytes[k*4+3]/1020
  mean+=bytes[k*4+2]/255
}
console.log({meanSquare:moment/(N*N),meanCavity:mean/(N*N)})
writeFileSync('public/studio/micro-normal.bin',bytes)
