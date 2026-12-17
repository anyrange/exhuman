import {test} from 'node:test'
import assert from 'node:assert/strict'
import {frontEdges} from '../../src/app/auto-align/face-outline.js'

const oval=[93,132,58,172,136,150,149,176,148,152,377,400,378,379,365,397,288,361,323]
function synthetic(reverse,contrast=120){
  const n=320,points=[],data=new Uint8ClampedArray(4*n*n)
  for(let i=0;i<oval.length;i++){
    const theta=Math.PI*i/(oval.length-1)
    points[oval[i]]={x:-106*Math.cos(theta)/n,y:-106*Math.sin(theta)/n,confidence:1}
  }
  for(let y=0;y<n;y++)for(let x=0;x<n;x++){
    const inside=Math.hypot(x+.5-n/2,y+.5-n/2)<100
    const index=4*(y*n+(reverse?n-1-x:x))
    data[index]=inside?contrast:0
  }
  return {points,photo:{data,width:n,height:n,ratio:1,reverse}}
}
test('front contour follows a visible edge on either image orientation',()=>{
  for(const reverse of [false,true]){
    const arc=frontEdges(synthetic(reverse))
    assert(arc.length>oval.length)
    assert(arc.filter(p=>p.observed).length>.9*arc.length)
    for(const p of arc)assert(Math.abs(Math.hypot(p.x,p.y)*320-100)<2.6)
  }
})
test('missing image, faint edges and clipped jaw use only available landmarks',()=>{
  const d=synthetic(false,4)
  const fallback=frontEdges(d)
  assert.equal(fallback.length,oval.length)
  assert.deepEqual(frontEdges({points:d.points}),fallback)
  d.points[oval[0]].confidence=0
  assert.deepEqual(frontEdges(d),fallback.slice(1))
})
