import test from 'node:test'
import assert from 'node:assert/strict'
import {cutSweep} from '../../src/hair-studio/brush.js'
import {N,stride,settings,style,validateGroom} from '../../src/hair-studio/curves.js'
import {fitDefaults} from '../../src/hair-studio/import.js'
import {commitTrim,trimFibers} from '../../src/hair-studio/trim.js'

// Projected followers with a shared guide well outside the brush. Ten
// pixels separate consecutive samples, so a small brush can miss both.
const line=(x,z=1)=>Float32Array.from({length:stride},(_,i)=>[x,10*Math.floor(i/3),z][i%3])
function projection(...paths){
  const points=Float32Array.of(...paths.flatMap(p=>[...p]))
  const ids=new Uint16Array(paths.length),fibers={out:points,ids}
  const base={src:line(180),strandOnly:true,fibers:points.slice(),links:ids}
  return {w:200,h:250,points,depth:()=>Infinity,fibers,base,zones:[1]}
}
const click=(data,point,radius=2)=>cutSweep(data,point,radius)(point)

test('a click clips a stray follower at the near edge of the circle, even at the very tip',()=>{
  const p=projection(line(30),line(33))
  const hits=click(p,{x:30,y:230})
  assert.deepEqual([...hits.keys()],[0])
  assert.deepEqual(hits.get(0),{t:22.8,x:30,y:228})
  assert.equal(click(p,{x:30,y:235}).size,0)
  assert.equal(click(p,{x:30,y:115}).get(0).t,11.3)
  assert.ok(click(p,{x:30,y:0}).get(0).t>0)
})

test('fast drags from empty space accumulate the path and keep the earliest cut per strand',()=>{
  const p=projection(line(30),line(60),line(90))
  const start={x:0,y:115},drag=cutSweep(p,start,2)
  assert.equal(drag(start).size,0)
  const hits=drag({x:75,y:115})
  assert.deepEqual([...hits.keys()],[0,1])
  assert.equal(hits.get(0).t,11.3)
  drag({x:75,y:85})
  drag({x:50,y:85})
  drag({x:50,y:155})
  drag({x:75,y:155})
  assert.equal(hits.get(0).t,11.3)
  assert.equal(hits.get(1).t,8.3)
  assert.equal(hits.size,2)
})

test('front depth is local to each lock, and deep cuts still respect sections and opaque surfaces',()=>{
  const p=projection(line(30),line(30,1.04),line(60,1.1),line(80,1.1),line(90))
  p.depth=x=>x===80?1:Infinity
  p.fibers.ids[4]=1
  p.zones=[1,2]
  const drag=(zone,depth)=>cutSweep(p,{x:0,y:115},2,zone,depth)({x:110,y:115})
  assert.deepEqual([...drag().keys()],[0,2,4])
  assert.deepEqual([...drag(1,.08).keys()],[0,1,2])
  assert.deepEqual([...drag(2).keys()],[4])
  p.depth=(x,y)=>y<115?0:Infinity
  assert.equal(click(p,{x:60,y:115}).get(2).t,11.5)
})

test('perspective maps the entry on the projected segment back to its 3D time',()=>{
  const p=projection(line(30))
  p.perspective=true
  p.points[5]=2
  assert.equal(click(p,{x:30,y:7}).get(0).t,1/3)
})

test('successive brush trims reuse source keys, preserve legacy Cut edits and survive JSON round trips',()=>{
  const p=projection(line(30),line(60)),original=p.points.slice()
  p.base.links=new Uint16Array(4) // Display every other row of the imported groom.
  const legacy={op:'Cut',hits:[[0,.5]],t:.8,delta:[0,0,0]}
  const groom={...settings('custom'),strandOnly:true,pending:false,fit:{...fitDefaults},edits:[legacy]}
  const styled=style(p.base,groom,p.base.src.subarray(0,3))
  const apply=hits=>commitTrim(groom,Array.from(hits,([id,{t}])=>[id,t]))
  apply(click(p,{x:60,y:115}))
  trimFibers(p.base,p.fibers,groom)
  assert.equal(p.points.at(-2),113)
  assert.equal(click(p,{x:60,y:115}).size,0)
  apply(click(p,{x:60,y:87}))
  assert.deepEqual(groom.edits,[legacy,{op:'Scissors',cuts:[2,8.5]}])
  const restored=JSON.parse(JSON.stringify(groom))
  validateGroom(restored,true)
  p.points.set(original)
  trimFibers(p.base,p.fibers,restored)
  assert.deepEqual(p.points.subarray(0,stride+3),original.subarray(0,stride+3))
  assert.equal(p.points.at(-2),85)
  assert.equal(p.fibers.times.at(-1),8.5)
  assert.deepEqual(p.base.fibers,original)
  assert.deepEqual(style(p.base,restored,p.base.src.subarray(0,3)),styled)
})
