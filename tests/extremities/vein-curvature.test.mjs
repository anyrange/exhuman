import test from 'node:test'
import assert from 'node:assert/strict'
import {footFields} from '../../src/extremities/foot-detail.js'
import {footVeinRoutes,veinSpan} from '../../src/extremities/foot-veins.js'

test('vein walls remain regular around bends even at maximum width',()=>{
  // In the material chart a normal offset of r pinches into a cusp
  // at r * curvature = 1. Bound curvature by the second derivative
  // of the cubic, linear in chord distance and largest at an end.
  const widest=footFields.find(f=>f.id==='width').max*.01*1.095
  for(const route of footVeinRoutes)for(let i=0;i+1<route.length;i++){
    const [,[length,a,b],[r,s]]=veinSpan(route,i)
    const curvature=Math.max(Math.abs(4*a+2*b),Math.abs(2*a+4*b))/length
    assert.ok(curvature*widest*Math.max(r,s)<1,'tight turn near '+route[i][0])
  }
})
