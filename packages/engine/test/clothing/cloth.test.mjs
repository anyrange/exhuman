import {test} from 'node:test'
import assert from 'node:assert/strict'
import {garmentInput,solveGarments,weld} from '../../src/clothing/nedo.ts'
import {bodyColliders} from '../../src/clothing/cloth-contact.ts'
import {project} from '../../src/clothing/stretch-fit.ts'
import {createGarment} from '../../src/clothing/wardrobe.ts'

const triangle=new Float32Array([0,0,0,1,0,0,0,1,0])
const body={anchor:triangle,triangles:[0,1,2]}
const pattern={positions:new Float32Array([...triangle,0,0,0]),pins:[3,0],seams:[[0,3]],indices:[0,1,2],groups:[]}
const item=createGarment('skirt')

test('sewn particles and animated pins use one solver index and preserve both drawing vertices',()=>{
  const poses=[pattern.positions,pattern.positions.map(x=>x+.25)]
  const {input,maps}=garmentInput(body,[triangle,triangle],[{pattern,poses,item}])
  assert.deepEqual([...maps[0]],[0,1,2,0])
  assert.deepEqual(input.pins,[0])
  assert.deepEqual([...new Float32Array(Uint8Array.from(Buffer.from(input.targets,'base64')).buffer)],[0,0,0,.25,.25,.25])
  assert.equal(weld({...pattern,seams:[[0,3,{strength:0}]]}).groups.length,4)
})

test('multiple pattern garments share one collision scene with distinct attachment indices',()=>{
  const part={pattern,item,poses:[pattern.positions]}
  const {input}=garmentInput(body,[triangle],[part,part])
  assert.deepEqual(input.indices,[0,1,2,3,4,5])
  assert.deepEqual(input.pins,[0,3])
  assert.deepEqual(input.bodyIndices,[0,1,2])
})

test('missing GPU backend reports an error without attempting another solve',async t=>{
  const calls=[]
  t.mock.method(globalThis,'fetch',async path=>{
    calls.push(path)
    return Response.json({error:'Metal unavailable'},{status:503})
  })
  await assert.rejects(solveGarments({input:{}}),/Metal unavailable/)
  assert.deepEqual(calls,['/api/clothing/nedo/garment'])
})

test('in-place body updates refit the same collision tree',()=>{
  const frame={positions:triangle.slice()}
  const tree=bodyColliders(body,frame)[0].tree
  assert.ok(tree.closest(.1,.1,0,.01))
  for(let i=2;i<9;i+=3)frame.positions[i]=1
  assert.equal(bodyColliders(body,frame)[0].tree,tree)
  assert.ok(!tree.closest(.1,.1,0,.01))
  assert.ok(tree.closest(.1,.1,1,.01))
})

test('a deferred branch can win a contact, including after excluding the nearest triangle',()=>{
  // The first half has a closer box but a hole at the query. The right
  // half is slightly farther away and contains the true nearest triangle.
  const points=[]
  for(const x of [-5,-4,-3,-2,-1,0,1,2,3,4,5,6]){
    const y=x<=0?x%2?1:-2:0
    points.push(x,y,0,x+.5,y,0,x,y+.5,0)
  }
  const tree=bodyColliders({triangles:Array.from({length:points.length/3},(_,i)=>i)},
    {positions:new Float32Array(points)})[0].tree
  assert.ok(tree.closest(.375,.125,0,1))
  assert.equal(tree.face,18)
  assert.ok(!tree.closest(.375,.125,0,.625),'strict radius')
  assert.ok(tree.closest(.375,.125,0,Infinity,new Set([18])))
  assert.equal(tree.face,12)
})

test('one lookup binds each loose fold while only projecting points within reach',()=>{
  const tree=bodyColliders(body,{positions:triangle.slice()})[0].tree
  const points=new Float64Array([.25,.25,-.031,.25,.25,-.032,.25,.25,-.1])
  const contacts=new Float32Array(points.length)
  let calls=0
  const closest=tree.closest
  tree.closest=(...args)=>{calls++;return closest(...args)}
  project(tree,points,contacts)
  assert.equal(calls,3)
  assert.deepEqual([...contacts],Array(3).fill([0,.25,.25]).flat())
  assert.ok(Math.abs(points[2]-.002)<1e-12)
  assert.equal(points[5],-.032)
  assert.equal(points[8],-.1)
})
