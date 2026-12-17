import test from 'node:test'
import assert from 'node:assert/strict'
import {preset,stride,guides} from '../../src/hair-studio/curves.js'

// Probe transverse slices of the crown. The old azimuth sweep left a
// continuous empty channel from the hairline to the gathering point.
for(const cut of ['tail','braid'])test(cut+' covers the crown without shifting roots or the lower style',()=>{
  const {src}=preset(cut)
  assert.equal(src.length,480*stride)
  for(const z of [.05,.025,0,-.025,-.05,-.065]){
    const xs=[]
    for(let id=0;id<guides;id++){
      const base=id*stride
      for(let k=base+3;k<base+stride;k+=3){
        if(src[k-1]<z||src[k+2]>=z||src[k+1]<1.68)continue
        const t=(z-src[k-1])/(src[k+2]-src[k-1])
        xs.push(src[k-3]+(src[k]-src[k-3])*t)
        break
      }
    }
    xs.sort((a,b)=>a-b)
    assert.ok(xs.filter(x=>Math.abs(x)<.005).length>=8,'Missing center guides at z='+z)
    for(let i=1;i<xs.length;i++)if(Math.abs(xs[i])<.04)
      assert.ok(xs[i]-xs[i-1]<.005,'Open crown at z='+z)
  }
  // Selected authored guide IDs at the hairline, temple, and nape.
  // Positions from the original presets are expressed in micrometres.
  const sample=(id,j)=>Array.from(src.slice(id*stride+3*j,id*stride+3*j+3),x=>Math.round(x*1e6))
  const ids=[0,241,479]
  assert.deepEqual(ids.map(i=>sample(i,0)),[
    [-1232,1692919,92194],[84232,1657771,8575],[1390,1528590,-71371]])
  assert.deepEqual(ids.map(i=>sample(i,15)),cut==='tail'?
    [[-13279,1575022,-156606],[25767,1553201,-187524],[-44,1550266,-202905]]:
    [[10205,1574109,-166500],[-7065,1553444,-182513],[3728,1553551,-185143]])
})
