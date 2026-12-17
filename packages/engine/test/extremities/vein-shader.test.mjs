import {test} from 'node:test'
import assert from 'node:assert/strict'
import {footVeinPaths} from '../../src/extremities/foot-veins.js'

// A route suppressed by a style must never strand a visible branch.
// The full, unfiltered graph can hide these errors at shared junctions.
function activePaths(anchor,branches){
  return footVeinPaths.filter(path=>path.visibility[anchor]>0&&(!path.fine||branches))
}
test('each vascular variant stays connected with or without its tributaries',()=>{
  for(const pattern of [0,1,2,3])for(const branches of [false,true]){
    const paths=activePaths(pattern,branches),links=new Map()
    const tips=new Set()
    for(const {points} of paths)for(const [i,[p,,strength]] of points.entries()){
      if(!links.has(p))links.set(p,new Set())
      if(!strength)tips.add(p)
      if(i===0)continue
      const from=points[i-1][0]
      links.get(from).add(p)
      links.get(p).add(from)
    }
    for(const [p,neighbors] of links)if(neighbors.size===1)
      assert.ok(tips.has(p),'exposed end should fade at '+p)
    const reached=new Set([paths[0].points[0][0]])
    for(const p of reached)for(const next of links.get(p))reached.add(next)
    assert.equal(reached.size,links.size)
  }
})

test('pattern zero retains the original network and each variant changes a main route',()=>{
  const original=activePaths(0,true)
  assert.equal(original.length,15)
  assert.equal(original.reduce((n,p)=>n+p.points.length-1,0),36)
  assert.ok(original.every(p=>p.visibility[0]===1))
  for(const path of footVeinPaths){
    assert.equal(path.visibility.length,4)
    assert.ok(path.visibility.every(v=>Number.isFinite(v)&&v>=0&&v<=1))
  }
  const signatures=new Set()
  for(const anchor of [0,1,2,3]){
    const main=activePaths(anchor,false)
    assert.ok(activePaths(anchor,true).length>main.length)
    signatures.add(JSON.stringify(main.map(p=>p.points)))
  }
  assert.equal(signatures.size,4)
})

test('swept and outer layouts taper toward the toes without a loop across the instep',()=>{
  for(const pattern of [1,2]){
    const points=new Set()
    let edges=0
    for(const route of activePaths(pattern,true)){
      const path=route.points
      assert.equal(path.at(-1)[2],0)
      assert.ok(path.at(-1)[1]<path[0][1])
      for(let i=0;i<path.length;i++){
        points.add(path[i][0])
        if(i)assert.ok(path[i][0][1]>path[i-1][0][1])
      }
      edges+=path.length-1
    }
    assert.equal(edges,points.size-1)
  }
})
