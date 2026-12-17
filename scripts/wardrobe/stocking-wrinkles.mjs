import {addonOutput} from '../../services/addon-path.mjs'
// Offline import only. Run with the updated Stocking Tears project zip.
// The application needs just the packed PNG, never Unity, the PSD or the FBX.
import {execFileSync} from 'node:child_process'
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {Texture,TextureLoader} from 'three'
import {FBXLoader} from 'three/examples/jsm/loaders/FBXLoader.js'

const zip=process.argv[2]
if(!zip)throw Error('Pass the updated Stocking Tears project zip as the first argument.')
const read=path=>execFileSync('unzip',['-p',zip,'Assets/Girl_Leg/'+path],{maxBuffer:128<<20})
const size=4096
const tmp=mkdtempSync(join(tmpdir(),'stocking-folds-'))
let rgb
try{
  const psd=join(tmp,'normal.psd')
  writeFileSync(psd,read('Waizi/Wazi_Normal_Tension.psd'))
  rgb=execFileSync('magick',[psd+'[0]','-alpha','off','-depth','8','rgb:-'],{maxBuffer:64<<20})
}finally{rmSync(tmp,{recursive:true,force:true})}
if(rgb.length!==size*size*3)throw Error('Expected the 4096-square tension normal.')

// FBXLoader also parses the materials. No browser or image decoding is needed.
globalThis.window={innerWidth:1,innerHeight:1,URL}
TextureLoader.prototype.load=()=>new Texture()
const scene=new FBXLoader().parse(Uint8Array.from(read('Girl.fbx')).buffer,'')
const mesh=scene.getObjectByName('Pantyhose').geometry
if(mesh.index)throw Error('Expected triangle soup.')
const {position,uv}=mesh.attributes

// Rest-pose axes in donor centimetres. Map each ring by angle, preserving
// both pants legs and the donor's inside-leg UV split. Skip the waistband.
const centers=[[2,13.5,2.15],[5,12.43,-.33],[8,11.23,-2.94],[12,11.06,-4.7],
  [30,10.91,-5.33],[40,10.73,-4.76],[45,10.27,-3.67],[50,9.34,-1.74],
  [60,9.58,-.1],[72,10.03,.44],[80,9.97,.89],[88,9.39,-.76],[100,9,-1]]
// The forefoot wraps around a separate axis running from the toes to the instep.
const footCenters=[[-15,13.3,1.4],[-12,14.16,1.33],[-9,14.57,1.99],[-6,14.27,2.61],[-3,13.86,3.55]]
const bands=[[4,22],[42,66],[76,97],[-14.6,-4]]
// Supersample so the donor's fine threads don't alias against our weave.
const scale=2,width=768*scale,rows=256*scale,height=rows*bands.length*2
const out=Buffer.alloc(width*height*3,Buffer.from([128,128,255]))
function vertex(i,side,lo,hi){
  const foot=lo<0,axis=foot?footCenters:centers
  const y=foot?-position.getZ(i):position.getY(i)
  let j=1
  while(j<axis.length-1&&y>axis[j][0])j++
  const [a,x0,z0]=axis[j-1],[b,x1,z1]=axis[j],t=(y-a)/(b-a)
  const angle=Math.atan2(position.getX(i)-side*(x0+t*(x1-x0)),(foot?position.getY(i):position.getZ(i))-z0-t*(z1-z0))
  return {x:width*(.5+angle/(2*Math.PI))-.5,y:rows*(y-lo)/(hi-lo)-.5,u:uv.getX(i),v:uv.getY(i)}
}
function paint(tri,slot){
  const [a,b,c]=tri
  for(const p of [b,c])p.x-=width*Math.round((p.x-a.x)/width)
  const det=(b.x-a.x)*(c.y-a.y)-(c.x-a.x)*(b.y-a.y)
  if(Math.abs(det)<1e-8)return
  const lastY=Math.min(rows-1,Math.max(a.y,b.y,c.y)),lastX=Math.max(a.x,b.x,c.x)
  for(let y=Math.max(0,Math.ceil(Math.min(a.y,b.y,c.y)));y<=lastY;y++){
    // Fade the boundary into neutral texels so filtered rows cannot bleed.
    const fade=Math.min(1,y/(rows*.05),(rows-1-y)/(rows*.05))
    for(let x=Math.ceil(Math.min(a.x,b.x,c.x));x<=lastX;x++){
      const t=((x-a.x)*(c.y-a.y)-(y-a.y)*(c.x-a.x))/det
      const s=((b.x-a.x)*(y-a.y)-(b.y-a.y)*(x-a.x))/det
      if(t<0||s<0||s+t>1)continue
      const u=size*(a.u+(b.u-a.u)*t+(c.u-a.u)*s)-.5
      const v=size*(1-a.v-(b.v-a.v)*t-(c.v-a.v)*s)-.5
      const i=Math.floor(u),j=Math.floor(v),dx=u-i,dy=v-j
      const dst=3*((height-1-slot*rows-y)*width+(x+width)%width)
      for(let ch=0;ch<2;ch++){
        const p=3*(j*size+i)+ch,q=p+3*size
        const value=(1-dy)*((1-dx)*rgb[p]+dx*rgb[p+3])+dy*((1-dx)*rgb[q]+dx*rgb[q+3])
        out[dst+ch]=Math.round(128+(value-128)*fade)
      }
    }
  }
}
for(let i=0;i<position.count;i+=3){
  const ids=[i,i+1,i+2],side=Math.sign(position.getX(i))
  const y=ids.map(j=>position.getY(j))
  if(!side||ids.some(j=>position.getX(j)*side<0))continue
  bands.forEach(([lo,hi],k)=>{
    if(lo<0){
      if(Math.min(...y)>8)return
      const z=ids.map(j=>-position.getZ(j))
      if(Math.max(...z)<lo||Math.min(...z)>hi)return
    }else if(Math.max(...y)<lo||Math.min(...y)>hi)return
    paint(ids.map(j=>vertex(j,side,lo,hi)),2*k+(side>0?1:0))
  })
}
const png=addonOutput('stockings/stocking-folds.png')
execFileSync('magick',['-size',width+'x'+height,'-depth','8','rgb:-','-filter','Gaussian',
  '-resize',width/scale+'x'+height/scale,'-strip','PNG24:'+png],{input:out,timeout:30000})
