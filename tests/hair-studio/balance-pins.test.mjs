import test from 'node:test'
import assert from 'node:assert/strict'
import {balancePins} from '../../src/hair-studio/balance-pins.js'
import {N,stride,settings,style,validateGroom} from '../../src/hair-studio/curves.js'
import {dt,shakeForce,simulate} from '../../src/hair-studio/dynamics.js'

const line=(a,b)=>t=>a.map((v,i)=>v+t*(b[i]-v))
const paths=[
  line([0,1.70,.08],[.035,1.605,.128]),
  line([.077,1.657,.028],[.073,1.501,-.029]),
  line([0,1.693,-.037],[0,1.245,-.104])
]
function fixture(curves=paths){
  const src=new Float32Array(curves.length*stride)
  curves.forEach((point,i)=>{
    for(let j=0;j<N;j++)src.set(point(j/(N-1)),i*stride+3*j)
  })
  const roots=src.filter((_,k)=>k%stride<3)
  const groom={...settings(),hold:20,stiffness:96,damping:34}
  return {groom,fit:()=>style({src},groom,roots)}
}

test('one reversible Pin stroke changes only the selected guide holds',()=>{
  const {groom,fit}=fixture()
  groom.edits.push({op:'Tint',hits:[[1,.7]],delta:[0,0,0],t:.5})
  const saved=structuredClone(groom),before=fit()
  const stroke=balancePins(before,2)
  assert.deepEqual(stroke,balancePins(before,2))
  assert.deepEqual(fit(),before)
  assert.equal(stroke.op,'Pin')
  assert.deepEqual(stroke.hits.map(([id])=>id),[1])
  groom.edits.push(JSON.parse(JSON.stringify(stroke)))
  validateGroom(groom,false)
  const after=fit()
  assert.deepEqual(after.out,before.out)
  assert.equal(after.holds[0],before.holds[0])
  assert.equal(after.holds[2],before.holds[2])
  assert.equal(after.holds[1],Math.fround(stroke.hits[0][1]*.96))
  assert.equal(Math.floor(after.holds[1]*(N-1)),N-3)
  assert.equal(balancePins(after,2),null)
  groom.edits.pop()
  assert.deepEqual(groom,saved)
  assert.deepEqual(fit(),before)
})

test('strong brush and section holds win, and a second application is a no-op',()=>{
  const {groom,fit}=fixture()
  groom.zones[1]={hold:98}
  groom.edits.push({op:'Pin',hits:[[1,1]],delta:[0,0,0],t:.5})
  const stroke=balancePins(fit())
  assert.deepEqual(stroke.hits.map(([id])=>id),[2])
  groom.edits.push(stroke)
  const {holds}=fit()
  assert.equal(holds[0],Math.fround(.98))
  assert.equal(holds[1],Math.fround(.96))
  assert.ok(holds[2]>.35&&holds[2]<.55)
  assert.equal(balancePins(fit()),null)
})

test('a returning curl cannot repin its loose end and empty paths add no hits',()=>{
  const {groom,fit}=fixture([
    t=>[.07+.11*Math.sin(Math.PI*t),1.63,.01],
    t=>[.055*Math.cos(4*Math.PI*t),1.64,.01+.055*Math.sin(4*Math.PI*t)],
    line([.18,1.64,.02],[.09,1.64,.02]),
    ()=>[.06,1.66,.05]
  ])
  groom.hold=0
  const stroke=balancePins(fit())
  assert.deepEqual(stroke.hits.map(([id])=>id),[0,1])
  groom.edits.push(stroke)
  const {holds}=fit()
  assert.ok(holds[0]>.15&&holds[0]<.3)
  assert.ok(holds[1]>.3&&holds[1]<.45)
})

test('Shake restrains the fringe and ear guide but the long end still swings',()=>{
  const {groom,fit}=fixture()
  function travel(){
    const fitted=fit(),solver=simulate(fitted,groom)
    const peak=[0,0,0]
    for(let f=0;f<200;f++){
      solver.step(f*dt,shakeForce(f*dt))
      for(let i=0;i<peak.length;i++){
        const k=(i+1)*stride-3
        peak[i]=Math.max(peak[i],Math.abs(solver.p[k]-fitted.out[k]))
      }
    }
    return peak
  }
  const before=travel()
  groom.edits.push(balancePins(fit()))
  const after=travel()
  for(const i of [0,1])assert.ok(after[i]>.001&&after[i]<before[i]*.5)
  assert.ok(after[2]>before[2]*.7)
})
