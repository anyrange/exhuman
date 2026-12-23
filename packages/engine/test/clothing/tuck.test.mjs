import test from 'node:test'
import assert from 'node:assert/strict'
import {coverSurface,hides,tuckUnder} from '../../src/clothing/tuck.ts'

// A flat square sheet facing +z, `n` cells wide, centred on the origin.
function sheet(size,n,z){
  const positions=new Float32Array(3*(n+1)**2),indices=[]
  for(let j=0;j<=n;j++)for(let i=0;i<=n;i++)
    positions.set([(i/n-.5)*size,(j/n-.5)*size,z],3*(j*(n+1)+i))
  for(let j=0;j<n;j++)for(let i=0;i<n;i++){
    const a=j*(n+1)+i,b=a+1,c=a+n+1,d=c+1
    indices.push(a,b,d,a,d,c)
  }
  return {positions,indices}
}
const groups=count=>[{name:'body',start:0,count}]

test('cloth proud of its cover goes beneath it, and cloth far from it stays',()=>{
  const jacket=sheet(.4,20,0),shirt=sheet(.8,40,.01)
  const cover=coverSurface('motoJacket',jacket.positions,jacket.indices,groups(jacket.indices.length))
  assert.equal(tuckUnder(cover,shirt.positions,shirt.indices),true)
  for(let i=0;i<shirt.positions.length;i+=3){
    const [x,y,z]=shirt.positions.subarray(i,i+3),r=Math.max(Math.abs(x),Math.abs(y))
    if(r<.19)assert.ok(z<=1e-6,`covered at ${x},${y}: ${z}`)
    if(r>.38)assert.ok(Math.abs(z-.01)<.001,`free at ${x},${y}: ${z}`)
  }
})

test('cloth already beneath its cover does not move',()=>{
  const jacket=sheet(.4,20,0),shirt=sheet(.4,20,-.01),before=shirt.positions.slice()
  const cover=coverSurface('motoJacket',jacket.positions,jacket.indices,groups(jacket.indices.length))
  assert.equal(tuckUnder(cover,shirt.positions,shirt.indices),false)
  assert.deepEqual(shirt.positions,before)
})

test('only a jacket over a top and a jumper over trousers hide anything',()=>{
  assert.ok(hides('motoJacket','tourTee')&&hides('knitCrew','trousers')&&hides('hoodie','trousers'))
  assert.ok(!hides('tourTee','motoJacket')&&!hides('knitCrew','plaidMini')&&!hides('checkShirt','slipDress'))
})

test('a hem band covers trousers, and the cuffs beside the hips do not',()=>{
  const near=sheet(.2,4,0),far=sheet(.2,4,0)
  for(let i=0;i<far.positions.length;i+=3)far.positions[i]+=.6
  const n=near.positions.length/3,positions=Float32Array.of(...near.positions,...far.positions)
  const indices=[...near.indices,...far.indices.map(i=>i+n)],bands=[{name:'ribbing',start:0,count:indices.length}]
  assert.equal(coverSurface('hoodie',positions,indices,bands,positions).indices.length,near.indices.length)
  assert.equal(coverSurface('plainHoodie',positions,indices,bands,positions).indices.length,indices.length)
})
