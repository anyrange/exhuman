import test from 'node:test'
import assert from 'node:assert/strict'
import {curve,looped,turns} from '../../src/motion/curves.ts'

const sample=(at,from,to,n=200,size=1)=>Array.from({length:n+1},(_,i)=>[...at(from+(to-from)*i/n,new Float64Array(size))])

test('a curve goes through its keys and never leaves the range between two of them',()=>{
  const times=[0,.2,1,1.1,2],values=[[0],[10],[10],[-4],[3]]
  const at=curve(times,values)
  for(const [i,t] of times.entries())assert.ok(Math.abs(at(t,new Float64Array(1))[0]-values[i][0])<1e-12)
  for(let i=1;i<times.length;i++){
    const [low,high]=[values[i-1][0],values[i][0]].sort((a,b)=>a-b)
    for(const [v] of sample(at,times[i-1],times[i]))assert.ok(v>=low-1e-9&&v<=high+1e-9)
  }
  assert.equal(at(-5,new Float64Array(1))[0],0)
  assert.equal(at(50,new Float64Array(1))[0],3)
})

test('a loop has no seam in place or speed, and a moving one carries on where it was',()=>{
  const rows=looped([0,.3,.7],[[0],[4],[-2]],1),at=curve(rows.times,rows.values),h=1e-5
  const speed=t=>(at(t+h,new Float64Array(1))[0]-at(t-h,new Float64Array(1))[0])/(2*h)
  assert.ok(Math.abs(at(0,new Float64Array(1))[0]-at(1,new Float64Array(1))[0])<1e-12)
  assert.ok(Math.abs(speed(0)-speed(1))<1e-3)
  const walk=looped([0,.5],[[0],[1]],1,([x],turn)=>[x+2*turn]),far=curve(walk.times,walk.values)
  for(const t of [0,.13,.5,.9])assert.ok(Math.abs(far(t,new Float64Array(1))[0]-2*t)<1e-9)
})

test('rotations stay unit length and take the short way round',()=>{
  const half=a=>[0,Math.sin(a/2),0,Math.cos(a/2)]
  const at=turns([0,1],[half(.2),half(.6).map(v=>-v)])
  for(const q of sample(at,0,1,40,4))assert.ok(Math.abs(Math.hypot(...q)-1)<1e-12)
  const [,y,,w]=at(.5,new Float64Array(4))
  assert.ok(Math.abs(2*Math.atan2(y,w)-.4)<1e-3)
})
