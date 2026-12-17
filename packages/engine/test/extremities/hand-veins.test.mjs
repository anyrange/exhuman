import {test} from 'node:test'
import assert from 'node:assert/strict'
import {veinSpan} from '../../src/extremities/foot-veins.js'
import {handVeinRoutes} from '../../src/extremities/hand-veins.js'

test('dorsal tributaries form one connected network with no visible severed ends',()=>{
  const links=new Map()
  for(const {points} of handVeinRoutes){
    for(const [i,[site,radius,visibility]] of points.entries()){
      assert.ok(radius>0&&visibility>=0&&visibility<=1)
      const incident=links.get(site)??new Set()
      links.set(site,incident)
      if(i)incident.add(points[i-1][0])
      if(i+1<points.length)incident.add(points[i+1][0])
    }
  }
  const network=new Set([links.keys().next().value])
  for(const site of network)for(const next of links.get(site))network.add(next)
  assert.equal(network.size,links.size)
  const tributaries=[]
  for(const {points} of handVeinRoutes){
    for(const [site,,visibility] of points)if(links.get(site).size===1){
      assert.equal(visibility,0)
      if(site[1]>=65)tributaries.push(site[0])
    }
  }
  // Distal ends fall in the three interdigital gaps in the normalized chart.
  assert.equal(tributaries.length,3)
  for(const [i,x] of tributaries.sort((a,b)=>a-b).entries())assert.ok(Math.abs(x-(i-1)*20)<6)
})

test('hand vessels taper smoothly through bends even at maximum width',()=>{
  for(const {points} of handVeinRoutes){
    let prior
    for(let i=0;i+1<points.length;i++){
      const [[,,x,y],[length,a,b],[r,s]]=veinSpan(points,i)
      const curvature=Math.max(Math.abs(4*a+2*b),Math.abs(2*a+4*b))/length
      // A normal offset folds through itself above the radius of curvature.
      assert.ok(curvature*1.6*1.09*Math.max(r,s)<1)
      const tangent=slope=>[(x-slope*y)/Math.hypot(1,slope),(y+slope*x)/Math.hypot(1,slope)]
      if(prior)for(const [j,value] of tangent(a).entries())assert.ok(Math.abs(value-prior[j])<1e-8)
      prior=tangent(b)
    }
  }
})
