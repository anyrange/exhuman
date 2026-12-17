import test from 'node:test'
import assert from 'node:assert/strict'
import {N,stride,settings,preset,style,children} from '../../src/hair-studio/curves.js'
import {clusterLocks} from '../../src/hair-studio/locks/cluster.js'

function fixture(n,position,order=i=>i){
  const keys=Uint32Array.from({length:n},(_,i)=>order(i))
  const out=new Float32Array(n*stride)
  for(let i=0;i<n;i++)for(let j=0;j<N;j++)out.set(position(keys[i],j/(N-1)),i*stride+j*3)
  return {keys,out,cut:'custom',ids:new Uint16Array(n),holds:Float32Array.of(.2),zones:Uint8Array.of(1)}
}

function validate(input,locks){
  const {groups,representatives,parent,parentCount,parentRepresentatives,seams}=locks
  const n=input.ids.length
  assert.ok(groups.length<=Math.min(n,960))
  assert.ok(parentCount<=Math.min(groups.length,240))
  assert.equal(groups.length,representatives.length)
  assert.equal(groups.length,parent.length)
  assert.equal(groups.length,seams.length)
  assert.equal(parentRepresentatives.length,parentCount)
  assert.equal(new Set(parent).size,parentCount)
  const seen=new Set()
  for(const [i,group] of groups.entries()){
    assert.ok(group.includes(representatives[i]))
    assert.ok(parent[i]<parentCount)
    const leader=parentRepresentatives[parent[i]]
    assert.equal(parent[leader],parent[i])
    assert.equal(seams[leader],seams[i])
    for(const fiber of group){
      assert.ok(fiber<n&&!seen.has(fiber))
      seen.add(fiber)
    }
  }
  assert.equal(seen.size,n)
}

test('stable keys determine groups and actual representatives, independent of draw order',()=>{
  const position=(i,t)=>[.04+.008*Math.sin(t*14+i*.1),1.7-.38*t,.08+i*.0001]
  function build(input){
    input.sourceLocks=Int32Array.from(input.keys,k=>k%7)
    input.inner=Uint8Array.from(input.keys,k=>k%2)
    const before=structuredClone(input)
    const locks=clusterLocks(input)
    assert.deepEqual(input,before)
    validate(input,locks)
    return {...locks,groups:locks.groups.map(g=>g.map(i=>input.keys[i])),
      representatives:Array.from(locks.representatives,i=>input.keys[i])}
  }
  assert.deepEqual(build(fixture(512,position)),build(fixture(512,position,i=>511-i)))
})

test('no crossing section, part, shoulder route, strong pin or braid lane even with conflicting source locks',()=>{
  const input=fixture(768,(i,t)=>{
    const side=i%2===0?1:-1,route=i&2?1:-1
    // All tips meet again behind the shoulder.
    return [side*.004,1.67-.35*t,t<.8?route*.05:-.05]
  })
  input.holds=Float32Array.from({length:12},(_,i)=>i%2?.96:.2)
  input.zones=Uint8Array.from(input.holds,(_,i)=>1+Math.floor(i/6))
  input.ids=Uint16Array.from(input.keys,i=>Math.floor(i/4)%12)
  input.cut='braid'
  input.sourceLocks=new Int32Array(input.ids.length)
  const locks=clusterLocks(input)
  validate(input,locks)
  const byParent=Array.from({length:locks.parentCount},()=>new Set())
  locks.groups.forEach((members,g)=>{
    for(const i of members)byParent[locks.parent[g]].add(i%48)
  })
  assert.ok(byParent.every(ids=>ids.size===1))
})

test('opposite curl phases and short wisps sharing roots, midpoint and guide remain distinct',()=>{
  const input=fixture(256,(i,t)=>{
    const amp=i%2===0?.012:-.012
    return [.065+amp*Math.sin(4*Math.PI*t),1.71-((i&2) ? .24 : .32)*t,.065+amp*(1-Math.cos(4*Math.PI*t))]
  })
  const locks=clusterLocks(input)
  validate(input,locks)
  for(const members of locks.groups)assert.ok(members.every(i=>i%4===members[0]%4))
})

test('source hints separate coincident paths, including zero length fibers',()=>{
  const input=fixture(128,()=>[0,1.67,0])
  input.sourceLocks=Int32Array.from(input.keys,i=>i%2)
  const locks=clusterLocks(input)
  validate(input,locks)
  for(const members of locks.groups)assert.ok(members.every(i=>i%2===members[0]%2))
  for(const n of [0,1]){
    const tiny=fixture(n,()=>[0,0,0])
    validate(tiny,clusterLocks(tiny))
  }
})

test('finished Cascade at 20k fibers has bounded fine and motion levels',()=>{
  const cut='cascade',base=preset(cut),s={...settings(cut),density:20000}
  const {src}=base,styled=style(base,s,src.filter((_,i)=>i%stride<3))
  const fibers=children(base,styled,s)
  const input={...fibers,cut,keys:Uint32Array.from(fibers.ids,(_,i)=>i),holds:styled.holds,zones:styled.zones}
  const locks=clusterLocks(input)
  validate(input,locks)
  assert.ok(locks.groups.length>=300&&locks.groups.length<=650)
  assert.ok(locks.parentCount>=96&&locks.parentCount<=180)
})

test('reject invalid coordinates or guide metadata before deriving locks',()=>{
  const input=fixture(4,()=>[.01,1.67,.03])
  assert.throws(()=>clusterLocks({...input,keys:new Uint32Array(3)}),/inputs/)
  assert.throws(()=>clusterLocks({...input,holds:new Float32Array()}),/guide/)
  input.out[19]=NaN
  assert.throws(()=>clusterLocks(input),/coordinates/)
})
