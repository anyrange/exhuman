import {test} from 'node:test'
import assert from 'node:assert/strict'
import {footVeinRoutes,veinSpan} from '../../src/extremities/foot-veins.js'

const irregular=[
  [[0,0],2.8,0],[[11,5],1.9,.67],[[13,8],.71,.63],
  [[14,29],.67,.29],[[13,32],.25,0]
]
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-8,a+' vs '+b)

test('adjacent vessel spans share a tangent plane and physical radius and depth gradients',()=>{
  for(const route of [...footVeinRoutes,irregular]){
    for(let i=1;i+1<route.length;i++){
      const [[,,x,y],[l,,s],a,da]=veinSpan(route,i-1)
      const [[,,u,v],[m,t],b,db]=veinSpan(route,i)
      const q=Math.hypot(1,s),r=Math.hypot(1,t)
      near((x-y*s)/q,(u-v*t)/r)
      near((y+x*s)/q,(v+u*t)/r)
      for(const j of [0,2]){
        near(a[j+1],b[j])
        near(da[j+1]/(l*q),db[j]/(m*r))
      }
    }
  }
})

test('taper and superficiality are monotone within each span including short terminal segments',()=>{
  for(const route of [...footVeinRoutes,irregular]){
    for(let i=0;i+1<route.length;i++){
      const [,,profiles,rates]=veinSpan(route,i)
      for(const j of [0,2]){
        const a=profiles[j],b=profiles[j+1]
        let prior=a
        for(let k=1;k<=64;k++){
          const t=k/64
          const value=a+(b-a)*t*t*(3-2*t)+t*(1-t)*((1-t)*rates[j]-t*rates[j+1])
          assert.ok((b-a)*(value-prior)>=-1e-10)
          if(a===b)near(value,a)
          prior=value
        }
        near(prior,b)
      }
    }
  }
})
