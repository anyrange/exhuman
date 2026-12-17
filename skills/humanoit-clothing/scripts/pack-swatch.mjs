// node pack-swatch.mjs private-atlas.jpg private-tile.png
// ImageMagick 7. Use only with inspected 2×2 atlases (height, OpenGL
// normal / perceptual roughness, ambient occlusion) in that order.
import {execFileSync} from 'node:child_process'
import {writeFileSync,realpathSync} from 'node:fs'
import {dirname,resolve,sep} from 'node:path'
import {fileURLToPath} from 'node:url'

const [, ,source,destination]=process.argv
if(!source||!destination?.endsWith('.png'))throw Error('Supply a source atlas and a new private PNG destination.')
const repo=realpathSync(fileURLToPath(new URL('../../../',import.meta.url)))
if((realpathSync(dirname(destination))+sep).startsWith(repo+sep))throw Error('Keep generated maps outside the checkout.')
const convert=(args,input)=>execFileSync('magick',args,{input,maxBuffer:5*1024*1024})
const data=convert([resolve(source),'-auto-orient','-resize','1024x1024','-depth','8','rgb:-'])
if(data.length!==1024*1024*3)throw Error('Expected one square image.')
const size=512,margin=8,overlap=40
const index=(x,y)=>3*((y+margin)*1024+x+margin)
const height=(x,y)=>data[index(x,y)+1]
// Find the row and column periods that best continue the yarn across the
// boundary. Leave out the divider and feather the remaining overlap.
function period(vertical){
  let best=Infinity,result
  for(let d=384;d<=size-margin*2-overlap;d++){
    let score=0
    for(let a=0;a<overlap;a+=2)for(let b=0;b<440;b+=3){
      const delta=vertical?height(b,a)-height(b,a+d):height(a,b)-height(a+d,b)
      score+=delta*delta
    }
    if(score<best){best=score;result=d}
  }
  return result
}
const width=period(false),rows=period(true),length=width*rows
const planes=Array.from({length:5},()=>new Float32Array(length))
const mix=t=>t>=overlap?0:.5+.5*Math.cos(Math.PI*t/overlap)
for(let y=0;y<rows;y++)for(let x=0;x<width;x++){
  const i=y*width+x,u=mix(x),v=mix(y)
  for(let dy=0;dy<=+(v>0);dy++)for(let dx=0;dx<=+(u>0);dx++){
    const k=index(x+dx*width,y+dy*rows),w=(dx?u:1-u)*(dy?v:1-v)
    const n=k+3*size,r=k+3*size*1024
    planes[0][i]+=w*data[k+1]
    planes[1][i]+=w*data[n]
    planes[2][i]+=w*data[n+1]
    planes[3][i]+=w*data[r+1]
    planes[4][i]+=w*data[r+3*size+1]
  }
}
// Center around the garment's authored roughness. A generated map may
// disagree with the height field. Use the latter to anchor the relief.
function standardize(a){
  const mean=a.reduce((s,x)=>s+x,0)/length
  const dev=Math.sqrt(a.reduce((s,x)=>s+(x-mean)**2,0)/length)
  for(let i=0;i<length;i++)a[i]=(a[i]-mean)/Math.max(6,dev)
}
const [h,xn,yn,rough,ao]=planes
planes.forEach(standardize)
const xs=new Float32Array(length),ys=new Float32Array(length)
for(let i=0;i<length;i++){
  xs[i]=h[i%width?i-1:i+width-1]-h[(i+1)%width?i+1:i-width+1]
  ys[i]=h[(i+width)%length]-h[(i+length-width)%length] // image rows point down
}
function align(slope,normal){
  standardize(slope)
  const correlation=normal.reduce((s,x,i)=>s+x*slope[i],0)/length
  const blend=Math.min(.72,Math.abs(correlation))
  for(let i=0;i<length;i++)slope[i]=slope[i]*(1-blend)+normal[i]*blend*Math.sign(correlation)
  return correlation.toFixed(2)
}
const alignment=[align(xs,xn),align(ys,yn)]
const rgba=new Uint8ClampedArray(4*length)
for(let i=0;i<length;i++){
  rgba[4*i]=128+41*xs[i]
  rgba[4*i+1]=128+41*ys[i]
  rgba[4*i+2]=128+32*rough[i]-10*h[i]
  rgba[4*i+3]=Math.max(50,239+27*ao[i]+22*h[i])
}
const png=convert(['-size',width+'x'+rows,'-depth','8','rgba:-','-strip','-define','png:color-type=6','png:-'],rgba)
writeFileSync(destination,png,{mode:0o600,flag:'wx'})
console.log(destination,width,rows,'normal / relief correlation',...alignment)
