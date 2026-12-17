import test from 'node:test'
import assert from 'node:assert/strict'
import {Vector3} from 'three'
import {N,stride} from '../../src/hair-studio/curves.js'
import {buildFrames} from '../../src/hair-studio/locks/frames.js'
import {portraitStrands} from '../../src/hair-studio/locks/portrait-strands.js'
import {blockSize,blocksPerFiber,resolution,viewDirections} from '../../src/hair-studio/locks/view-bins.js'

function fixture(n,fn,exposed){
  const out=new Float32Array(n*stride),ids=new Uint16Array(n)
  for(let i=0;i<n;i++)for(let j=0;j<N;j++)out.set(fn(i,j/(N-1),j),i*stride+j*3)
  const fibers={ids,out,holds:Float32Array.of(.4),zones:Uint8Array.of(2),cut:'custom'}
  const groups=Array.from({length:Math.ceil(n/6)},(_,k)=>Array.from({length:Math.min(6,n-6*k)},(_,i)=>6*k+i))
  const representatives=Uint16Array.from(groups,g=>g[0])
  const frames=buildFrames(fibers,{groups,representatives})
  const bake={fiberLocks:Uint16Array.from(ids,(_,i)=>Math.floor(i/6)),rig:{frames}}
  if(exposed){
    const directions=viewDirections(),words=Math.ceil(n*blocksPerFiber/32)
    const masks=new Uint32Array(directions.length/3*words)
    for(let i=0;i<n;i++)for(let b=0;b<blocksPerFiber;b++)for(let v=0;v<directions.length/3;v++){
      const section=i*blocksPerFiber+b
      if(exposed(i,b,v))masks[v*words+(section>>5)]|=1<<(section&31)
    }
    bake.exposure={masks,directions,blockSize,blocksPerFiber,resolution}
  }
  return [bake,fibers]
}
const xyz=(a,i)=>new Vector3().fromArray(a,3*i)
const width=(g,i)=>xyz(g.positions,i+1).distanceTo(xyz(g.positions,i))
function verify(g,bake,fibers,budget){
  const vertices=g.lockIds.length
  assert.ok(vertices<=budget)
  assert.equal(g.indices.length,6*(vertices/2-g.count))
  assert.equal(g.uv.length,vertices*2)
  for(const field of ['tangents','normals','positions'])assert.equal(g[field].length,vertices*3)
  for(const a of Object.values(g))if(ArrayBuffer.isView(a))assert.ok(a.every(Number.isFinite))
  assert.ok(g.indices.every(i=>i<vertices))
  assert.equal(new Set(g.fiberIds).size,g.count)
  for(let i=0;i<vertices;i+=2){
    const id=g.fiberIds[i],j=g.stations[i]
    assert.ok(Number.isInteger(j)&&j>=0&&j<N)
    assert.equal(g.lockIds[i],bake.fiberLocks[id])
    assert.equal(g.uv[i*2],0);assert.equal(g.uv[i*2+2],1)
    assert.ok(g.uv[2*i+1]>=0&&g.uv[2*i+1]<=1)
    assert.ok(g.weights[i]>=0&&g.weights[i]<=1)
    if(i&&id===g.fiberIds[i-2]){
      assert.ok(j>g.stations[i-2])
      assert.ok(g.uv[2*i+1]>g.uv[2*i-3])
    }
    const a=xyz(g.positions,i),b=xyz(g.positions,i+1)
    assert.ok(a.clone().lerp(b,.5).distanceTo(xyz(fibers.out,id*N+j))<2e-7)
    const t=xyz(g.tangents,i),n=xyz(g.normals,i)
    assert.ok(Math.abs(t.length()-1)<1e-6&&Math.abs(n.length()-1)<1e-6)
    assert.ok(Math.abs(t.dot(n))<1e-6)
    assert.ok(b.sub(a).normalize().dot(t)>.999)
  }
  for(let i=0;i<g.indices.length;i+=3){
    const [a,b,c]=g.indices.subarray(i,i+3)
    assert.ok(g.fiberIds[a]===g.fiberIds[b]&&g.fiberIds[b]===g.fiberIds[c])
  }
}

test('fixed budget spends rows on actual exposed roots, tips and interior strokes reproducibly',()=>{
  const [bake,fibers]=fixture(180,(i,t)=>[(i-90)*.001,1.69-.3*t,.11+.008*Math.sin(4*t)],
    (i,b)=>i%4!==3&&b===[0,2,5][i%4])
  const budget=463,options={vertexBudget:budget}
  const g=portraitStrands(bake,fibers,options)
  verify(g,bake,fibers,budget)
  assert.deepEqual(g,portraitStrands(bake,fibers,options))
  assert.ok(g.fiberIds.every(id=>id%4!==3))
  assert.deepEqual([...new Set(g.fiberIds.map(i=>i%4))].sort(),[0,1,2])
  assert.ok(g.stations.includes(0)&&g.stations.includes(N-1))
  assert.ok(g.lockIds.length>budget-30)
  for(let i=0;i<g.fiberIds.length;i+=2){
    if(i===0||g.fiberIds[i]!==g.fiberIds[i-1]){
      if(g.stations[i]>0)assert.equal(g.weights[i],0)
    }
    if(g.fiberIds[i]!==g.fiberIds[i+2])assert.equal(g.weights[i],0)
  }
})

test('sparse trims keep physical arc coordinates, exact bindings and a fine taper',()=>{
  const [bake,fibers]=fixture(3,(i,t)=>[(i-1)*.005,1.68-(.03+.08*i)*t*t,.12])
  const g=portraitStrands(bake,fibers)
  verify(g,bake,fibers,28000)
  assert.equal(g.count,3)
  for(let i=0;i<g.lockIds.length;i+=2){
    const j=g.stations[i]
    assert.ok(Math.abs(g.uv[2*i+1]-(j/(N-1))**2)<4e-6)
    assert.ok(g.normals[3*i+2]>.99)
    if(j===N-1)assert.ok(width(g,i)<width(g,i-2)*.7)
  }
  for(let i=0;i<g.indices.length;i+=3){
    const [a,b,c]=g.indices.subarray(i,i+3),p=xyz(g.positions,a)
    const face=xyz(g.positions,b).sub(p).cross(xyz(g.positions,c).sub(p))
    assert.ok(face.normalize().dot(xyz(g.normals,a))>.99)
  }
})

test('ringlet turns keep their original knots, repeated trailing knots remain finite',()=>{
  const [bake,fibers]=fixture(3,(i,t,j)=>{
    if(i===1)return [0,1.62,.12]
    if(i===2)return [0,1.62-.005*Math.min(12,j),.12]
    return [.013*Math.cos(t*8*Math.PI),1.68-.15*t,.115+.013*Math.sin(t*8*Math.PI)]
  })
  const g=portraitStrands(bake,fibers)
  verify(g,bake,fibers,28000)
  assert.equal(g.count,2)
  assert.equal(g.fiberIds.filter(i=>i===0).length,2*N)
  assert.ok(!g.fiberIds.includes(1))
  assert.ok(g.stations.some((s,k)=>g.fiberIds[k]===2&&s===N-1))
})

test('tiny budgets and empty or completely hidden input produce empty geometry safely',()=>{
  const [bake,fibers]=fixture(2,(_,t)=>[0,1.65-.12*t,.095],()=>false)
  assert.equal(portraitStrands(bake,fibers).count,0)
  delete bake.exposure
  assert.equal(portraitStrands(bake,fibers,{vertexBudget:3}).positions.length,0)
  assert.equal(portraitStrands(...fixture(0,()=>[])).count,0)
  assert.throws(()=>portraitStrands(bake,fibers,{vertexBudget:65536}))
  assert.throws(()=>portraitStrands(bake,fibers,{radius:NaN}))
})

test('lateral perimeter strands retain a visible width in straight-on portraits',()=>{
  const [bake,fibers]=fixture(12,(i,t)=>[.12+.001*i,1.61-.14*t,.01])
  const g=portraitStrands(bake,fibers)
  verify(g,bake,fibers,28000)
  const tilts=Array.from(g.stations,(j,i)=>j===0?g.normals[i*3+2]:0)
  assert.ok(Math.min(...tilts)<-.1&&Math.max(...tilts)>.1)
  assert.ok(g.normals.every((x,i)=>i%3!==0||x>.9))
})
