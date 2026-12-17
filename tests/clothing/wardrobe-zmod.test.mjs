import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync,readdirSync} from 'node:fs'
import {zipSync} from 'fflate'
import {meshPattern} from '../../src/clothing/pattern.js'
import {createGarment,normalizeWardrobe,packWardrobe} from '../../src/clothing/wardrobe.js'
import {appendBlock,readZmod} from '../../src/clothing/wardrobe-zmod.js'

const base=process.env.ZMOD_LIBRARY
const raglan=process.env.ZMOD_FRONT
const sleeve=process.env.ZMOD_SLEEVE
test('invalid files do not fall back to a new rectangle',()=>{
  for(const bytes of [new Uint8Array(128),zipSync({'dummy.blo':new Uint8Array(52)}),zipSync({'other.fab':new Uint8Array(32)})]){
    assert.throws(()=>readZmod(bytes),/Cannot import/)
  }
})

test('appending panels moves their drafting coordinates, pins, curves and seams together without mutating source',()=>{
  const target=createGarment('custom'),block=createGarment('custom')
  const panel=block.pattern.panels[0]
  panel.layout={x:365,y:30}
  Object.assign(panel.points[0],{cx:365,cy:-20})
  panel.offsetY=-50
  block.pattern.pins.push({panel:'front',x:365,y:175})
  block.pattern.seams.push({a:{panel:'front',edge:1,start:0,end:.5},b:{panel:'front',edge:3,start:.8,end:.3},strength:.75})
  block.regions.front.material.color='#905530'
  const original=structuredClone(block)
  for(let i=1;i<=2;i++){
    const previous=target.pattern.panels.at(-1)
    assert.equal(appendBlock(target,block),target)
    assert.deepEqual(block,original)
    const added=target.pattern.panels.at(-1)
    const dx=added.points[0].x-panel.points[0].x,dy=added.points[0].y-panel.points[0].y
    assert.ok(added.points[0].x>previous.points[1].x)
    assert.equal(added.points[0].cx,365+dx)
    assert.equal(added.points[0].cy,-20+dy)
    assert.equal(added.points[0].pin,true)
    assert.deepEqual(added.layout,{x:365+dx,y:30+dy})
    assert.equal(added.offsetY,-50)
    assert.equal(target.region,added.id)
    assert.deepEqual(target.regions[added.id],block.regions.front)
    assert.notEqual(target.regions[added.id].material,block.regions.front.material)
    assert.deepEqual(target.pattern.pins.at(-1),{panel:added.id,x:365+dx,y:175+dy})
    const seam=target.pattern.seams.at(-1)
    assert.equal(seam.a.panel,added.id)
    assert.equal(seam.b.panel,added.id)
    assert.equal(seam.b.end,.3)
    assert.equal(seam.strength,.75)
    assert.equal(new Set(target.pattern.panels.map(p=>p.id)).size,i+1)
  }
  assert.deepEqual(createGarment('custom',target),target)
})

test('failure to append leaves the existing pattern intact',()=>{
  const target=createGarment('custom'),block=createGarment('custom')
  const snapshot=structuredClone(target)
  assert.throws(()=>appendBlock(target,createGarment('shirt')),/custom pattern/)
  block.pattern.panels=Array.from({length:64},(_,i)=>{
    const id='part-'+(i+1)
    block.regions[id]=block.regions.front
    return {...block.pattern.panels[0],id}
  })
  assert.throws(()=>appendBlock(target,block),/64 panels/)
  assert.deepEqual(target,snapshot)
})

test('two copies of an imported sleeve pair retain their own sewing and fabrics',{skip:!raglan||!sleeve},()=>{
  const target=readZmod(readFileSync(raglan)),arms=readZmod(readFileSync(sleeve))
  appendBlock(target,arms)
  appendBlock(target,arms)
  assert.equal(target.pattern.panels.length,5)
  assert.equal(new Set(target.pattern.seams.map(s=>s.a.panel)).size,4)
  assert.deepEqual(createGarment('custom',target),target)
  assert.equal(meshPattern(target.pattern,{item:target}).groups.length,5)
})

test('a modular front body retains its metric size and curved neckline and hangs from both shoulders',{skip:!raglan},()=>{
  const item=readZmod(readFileSync(raglan))
  const panel=item.pattern.panels[0]
  assert.equal(panel.name,'Body_Front')
  assert.equal(item.regions.whole.fit.autoSize,false)
  assert.equal(panel.placement,'front')
  assert.ok(panel.points.some(p=>Number.isFinite(p.cx)))
  assert.ok(panel.points.filter(p=>p.pin).length>=2)
  const xs=panel.points.map(p=>p.x)
  assert.ok(Math.abs(Math.max(...xs)-Math.min(...xs)-455)<.1)
})
test('a sleeve pair retains its opposed sewing directions and distinct mirrored pieces',{skip:!sleeve},()=>{
  const item=readZmod(readFileSync(sleeve),stats=>assert.equal(stats.joinPairs,2))
  assert.equal(item.pattern.panels.length,2)
  const sewn=new Set()
  for(const {a,b} of item.pattern.seams){
    sewn.add(a.panel)
    assert.equal(a.panel,b.panel)
    assert.ok((a.end-a.start)*(b.end-b.start)<0)
  }
  assert.equal(sewn.size,2)
})

test('user-supplied modular blocks load into editable patterns, triangulate and retain their saved joins',{skip:!base},t=>{
  const paths=readdirSync(base,{recursive:true}).filter(f=>f.endsWith('.zmod'))
  assert.ok(paths.length>0)
  const totals={blocks:paths.length,panels:0,spans:0}
  for(const path of paths){
    const item=readZmod(readFileSync(base+'/'+path),stats=>{
      assert.ok(stats.maxEndpointError<.05,path)
      assert.ok(stats.maxFitError<=.25,path)
      for(const [key,value] of Object.entries(stats)){
        totals[key]=key.startsWith('max')?Math.max(totals[key]||0,value):(totals[key]||0)+value
      }
    })
    const wardrobe={version:1,items:[item],selected:item.id}
    const restored=normalizeWardrobe(JSON.parse(JSON.stringify(packWardrobe(wardrobe))))
    assert.deepEqual(restored,wardrobe,path)
    const mesh=meshPattern(item.pattern,{item})
    assert.ok(mesh.positions.length&&mesh.positions.every(Number.isFinite),path)
    assert.ok(mesh.rest2d.length&&mesh.rest2d.every(Number.isFinite),path)
    assert.ok(mesh.indices.every(i=>i<mesh.positions.length/3),path)
    assert.equal(mesh.groups.length,item.pattern.panels.length,path)
    totals.panels+=item.pattern.panels.length
    totals.spans+=item.pattern.seams.length
  }
  t.diagnostic(JSON.stringify(totals))
})
