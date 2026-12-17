// Run with node scripts/hair-studio/portrait-cuts.mjs. No project or device
// timing needed. This checks data, draws and bounds for all built-in cuts.
// A small synthetic two-key bend exercises playback independent of clothing.
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {PerspectiveCamera} from 'three'
import {cuts,settings,preset,style,children,N,stride} from '../../src/hair-studio/curves.js'
import {buildLocks} from '../../src/hair-studio/locks/build.js'
import {portraitArchive} from '../../src/hair-studio/locks/portrait-bake.js'
import {readPortrait} from '../../src/hair-studio/locks/portrait-player.js'
import {loadPortrait} from '../../src/hair-studio/locks/portrait-viewer.js'
import {viewDirections} from '../../src/hair-studio/locks/view-bins.js'
import {supportBytes} from '../../src/hair-studio/locks/support.js'

const player=readFileSync(new URL('../../src/hair-studio/locks/portrait-player.js',import.meta.url),'utf8')
const renderer={getCurrentViewport:v=>v.set(0,0,1280,720)}
const directions=viewDirections()
const camera=new PerspectiveCamera()
for(const cut of Object.keys(cuts)){
  const base={...preset(cut),cut},groom=settings(cut)
  const styled=style(base,groom,base.src.filter((_,i)=>i%stride<3))
  const fibers=children(base,styled,groom)
  const bake=buildLocks({...fibers,cut,zones:styled.zones,holds:styled.holds,
    keys:Uint32Array.from(fibers.ids,(_,i)=>i)})
  const locks=bake.clusters.groups.length
  const rest=new Float32Array(locks*N*4)
  const bend=Float32Array.from(rest,(_,i)=>i%4?0:.008*((Math.floor(i/4)%N)/(N-1))**2)
  const empty=new Uint8Array(supportBytes)
  for(let i=0;i<empty.length;i+=4)empty[i]=empty[i+1]=255
  const {files,info}=portraitArchive(bake,fibers,{groom,hairColor:'#b0804a'},
    {motion:[rest,bend],loop:true,fps:10,clipName:'Test',player,support:[empty,empty]})
  const desc={portrait:info,source:{locks,fibers:fibers.ids.length},motion:{name:'Test',loop:true,frames:3,fps:10,duration:.2}}
  const bytes=files['portrait.bin']
  const {m}=readPortrait(bytes,desc)
  const clip=await loadPortrait(bytes,desc),hair=clip.create()
  const [core,,detail]=hair.root.children
  let minimum=Infinity,maximum=0
  function sample(x,y,z){
    camera.position.set(x,y,z)
    camera.lookAt(0,0,0)
    camera.updateMatrixWorld()
    core.onBeforeRender(renderer,null,camera)
    core.onAfterRender()
    const n=detail.geometry.instanceCount
    assert(n>0&&n<=m.drawCapacity,cut+' exceeded its baked section draw range')
    minimum=Math.min(minimum,n)
    maximum=Math.max(maximum,n)
  }
  try{
    hair.setTime(.055)
    for(let i=0;i<directions.length;i+=3)sample(directions[i],directions[i+1],directions[i+2])
    // Sample every enclosing triangle at its barycenter where all three
    // contributors are active. Include the axes and seams above.
    for(let o=0;o<8;o++)for(let i=0;i<4;i++)for(let j=0;i+j<4;j++){
      for(const u of (i+j===3?[1/3]:[1/3,2/3])){
        const x=i+u,y=j+u,z=4-x-y
        sample(o&1?-x:x,o&2?-y:y,o&4?-z:z)
      }
    }
    assert.equal(maximum,m.drawCapacity,cut)
    console.log(JSON.stringify({cut,fibers:m.fibers,locks,cards:m.cards,kinds:[...new Set(bake.rig.frames.kinds)],
      minimum,maximum,capacity:m.drawCapacity}))
  }finally{hair.dispose();clip.dispose()}
}
