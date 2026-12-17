import {addonOutput} from '../../services/addon-path.mjs'
// Offline only. Pass the updated Stocking Tears project zip as the first argument.
// The application consumes raw linear RGBA bytes, one complete mask per layer,
// with the bottom row first (Unity v = 0). No Unity assets need to be unpacked.
import {execFileSync} from 'node:child_process'
import {writeFileSync} from 'node:fs'
import {zlibSync} from 'fflate'

const zip=process.argv[2]
if(!zip)throw Error('Pass the updated Stocking Tears project zip as the first argument.')
const read=name=>execFileSync('unzip',['-p',zip,'Assets/Resources/dong/Stocking'+name],{maxBuffer:128<<20})
const target=ext=>addonOutput('stockings/stocking-tears'+ext)
const size=1024
const holes=['Small_01','Small_02','Small_03','Small_04','Small_05','Large_01','Largest']
const runs=['Small_01','Small_02','Small_03','Small_04','Large_02','Large_01','Large_01']
const linear=Array.from({length:256},(_,i)=>{
  const x=i/255
  return x<=.04045?x/12.92:((x+.055)/1.055)**2.4
})

// The PSD's fourth composite channel is the mask. Image decoders can treat it
// as an auxiliary channel and return opaque alpha, so read the scanlines directly.
function composite(name){
  const file=read(name),n=file.readUInt32BE(14)
  if(file.toString('ascii',0,4)!=='8BPS'||file.readUInt16BE(4)!==1||file.readUInt16BE(12)!==4||
    file.readUInt32BE(18)!==n||![size,size*2].includes(n)||file.readUInt16BE(22)!==8||file.readUInt16BE(24)!==3)
    throw Error('Expected square RGB PSD with four 8-bit channels: '+name)
  let p=26
  // Skip color mode data, image resources, and the layer/mask section.
  for(let i=0;i<3;i++)p+=4+file.readUInt32BE(p)
  if(file.readUInt16BE(p)!==1)throw Error('Expected PackBits compression: '+name)
  const table=p+2
  p=table+n*4*2
  const data=Buffer.alloc(n*n*4)
  for(let row=0;row<n*4;row++){
    const end=p+file.readUInt16BE(table+2*row)
    let out=row*n
    while(p<end){
      const tag=file.readInt8(p++)
      if(tag>=0){
        file.copy(data,out,p,p+tag+1)
        out+=tag+1
        p+=tag+1
      }else if(tag!==-128){
        data.fill(file[p++],out,out+1-tag)
        out+=1-tag
      }
    }
    if(p!==end||out!==(row+1)*n)throw Error('Invalid PackBits row '+row+' in '+name)
  }
  return {n,data}
}

// RGB = hole alpha, run alpha, run green. A holds the combined hole-edge
// darkness from Girl_P.unity's inner (2), outer (1) and width (5) controls.
// All four PSD planes are independent masks, even where alpha is zero.
const pixels=Buffer.alloc((holes.length+1)*size*size*4)
function pack(name,channel,layer){
  const {n,data}=composite(name)
  const decode=/sRGBTexture: 1/.test(read(name+'.meta').toString())
  const rgb=decode?linear:linear.map((_,i)=>i/255)
  const step=n/size
  for(let y=0;y<size;y++)for(let x=0;x<size;x++){
    let a=0,g=0,r=0
    for(let dy=0;dy<step;dy++)for(let dx=0;dx<step;dx++){
      const i=(n-1-y*step-dy)*n+x*step+dx
      a+=data[3*n*n+i]
      g+=rgb[data[n*n+i]]
      if(channel===0)r+=rgb[data[i]]
    }
    const dst=((layer*size+y)*size+x)*4+channel
    const samples=step*step
    pixels[dst]=Math.round(a/samples)
    if(channel===1)pixels[dst+1]=Math.round(255*g/samples)
    else{
      const outer=(r/samples)**.4375*(1-a/(255*samples))
      const inner=Math.min(1,2*g/samples)
      pixels[dst+3]=Math.round(255*(1-(1-inner)*(1-outer)))
    }
  }
}

for(let i=0;i<holes.length;i++){
  pack('Hole'+holes[i]+'.psd',0,i)
  pack('Run'+runs[i]+'.psd',1,i)
}

// Bake the extended-run term in StockingTear.hlsl once, in layer 7's R.
// The shader remaps u to the central 26% of the artwork. Keep v unfolded here
// so the runtime can mirror-repeat it independently of the stretched envelope.
function packDetail(){
  const png=read('RunDetail.png')
  const n=png.readUInt32BE(16)
  const rgba=execFileSync('magick',['png:-','-depth','8','rgba:-'],{input:png,maxBuffer:16<<20})
  if(png.readUInt32BE(20)!==n||rgba.length!==4*n*n)throw Error('Expected square RGBA run detail.')
  const luma=new Float32Array(n*n),alpha=new Float32Array(n*n)
  for(let i=0;i<luma.length;i++){
    const j=4*i
    luma[i]=.2126*linear[rgba[j]]+.7152*linear[rgba[j+1]]+.0722*linear[rgba[j+2]]
    alpha[i]=rgba[j+3]/255
  }
  function sample(src,width,u,v){
    const x=Math.max(0,Math.min(width-1,u*width-.5))
    const y=Math.max(0,Math.min(width-1,(1-v)*width-.5))
    const i=Math.floor(x),j=Math.floor(y),dx=x-i,dy=y-j
    const a=j*width,b=Math.min(j+1,width-1)*width,k=Math.min(i+1,width-1)
    return (1-dy)*(src[a+i]*(1-dx)+src[a+k]*dx)+dy*(src[b+i]*(1-dx)+src[b+k]*dx)
  }
  const mipSize=size/16
  const broad=new Float32Array(mipSize*mipSize)
  for(let y=0;y<size;y++)for(let x=0;x<size;x++)
    broad[(y>>4)*mipSize+(x>>4)]+=sample(luma,n,(x+.5)/size,1-(y+.5)/size)/256
  for(let y=0;y<size;y++)for(let x=0;x<size;x++){
    const u=.37+.26*(x+.5)/size,v=(y+.5)/size
    const fiber=Math.min(1,Math.max(0,3.5*(sample(broad,mipSize,u,v)-sample(luma,n,u,v))))
    pixels[4*((holes.length*size+y)*size+x)]=Math.round(255*fiber*sample(alpha,n,u,v))
  }
}
packDetail()
writeFileSync(target('.bin'),zlibSync(pixels,{level:9}))

// Keep CPU contact masks available synchronously in both the worker and the
// editor. Area filtering preserves yarn coverage. Skip blank spans per plane
// so the contact table needs neither a decompressor import nor a separate fetch.
const low=128,step=size/low,bytes=[]
for(let c=0;c<4;c++){
  const plane=Buffer.alloc(holes.length*low*low)
  for(let y=0;y<low*holes.length;y++)for(let x=0;x<low;x++){
    let sum=0
    for(let j=0;j<step;j++)for(let i=0;i<step;i++)
      sum+=pixels[4*((y*step+j)*size+x*step+i)+c]
    plane[y*low+x]=Math.round(sum/(step*step))
  }
  for(let p=0;p<plane.length;){
    const start=p
    while(p<plane.length&&!plane[p]&&p-start<255)p++
    const first=p
    while(p<plane.length&&plane[p]&&p-first<255)p++
    bytes.push(first-start,p-first,...plane.subarray(first,p))
  }
}
writeFileSync(addonOutput('stockings/contact.txt'),Buffer.from(bytes).toString('base64'))
