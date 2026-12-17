import test from 'node:test'
import assert from 'node:assert/strict'
import {Vector3} from 'three'
import {rig} from '../../scripts/qa/shape.mjs'
import {createGarment} from '../../src/clothing/wardrobe.js'
import {buildShell,shellSettings} from '../../src/clothing/fitted-shell.js'
import {damageRecord} from '../../src/clothing/damage-test.js'
import {normalizeDamageBake} from '../../src/clothing/damage-record.js'
import {growPattern,growDamage,pickDamage,projectDamage,repairDamage,tearValue} from '../../src/clothing/knit-damage.js'
import {knitSurface} from '../../src/clothing/knit-surface.js'
import {stockingDetail} from '../../src/clothing/stocking-pack.js'

const item=createGarment('stocking',{damageProfile:'staged'})
item.regions.band.fit.highTop=true
item.regions.band.contact.enabled=false
const body=await rig()
function fixture(t){
  const shell=buildShell(body,null,shellSettings(item))
  t.after(()=>shell.geometry.dispose())
  function at(y,sign=1){
    const v=new Vector3(),target=new Vector3(sign*.12,y,.08)
    let best=Infinity,index
    for(let i=0;i<shell.count;i++){
      if(shell.keys[shell.part[i]]!=='leg')continue
      const d=v.fromArray(shell.ref,i*3).distanceToSquared(target)
      if(d<best){best=d;index=i}
    }
    return {center:v.fromArray(shell.ref,index*3),index,region:'leg',sign}
  }
  return {shell,at}
}

test('new openings retain distinct artwork across a refit and remain independently repairable',{skip:!stockingDetail},t=>{
  const {shell,at}=fixture(t),other=fixture(t).shell
  const picks=[at(.22),at(.42),at(.605),at(.22,-1),at(.42,-1)]
  const generate=()=>picks.reduce((marks,h)=>growPattern(shell,marks,h),[])
  const marks=generate()
  assert.equal(new Set(marks.map(m=>m.pattern.hole)).size,5)
  assert.deepEqual(marks,generate())
  for(let i=1;i<5;i++)assert.notEqual(marks[i].pattern.run,marks[i-1].pattern.run)
  const bake=damageRecord(marks)
  assert.equal(bake.generator,2)
  const saved=normalizeDamageBake(JSON.parse(JSON.stringify(bake)))
  assert.deepEqual(saved,bake)
  const {runs,inactive}=projectDamage(other,saved.marks)
  assert.deepEqual(inactive,[])
  for(const [i,h] of picks.entries()){
    assert.equal(pickDamage(runs,h),marks[i].id)
    assert.ok(tearValue(runs[i],...h.center.toArray())>.75)
    assert.equal(tearValue(runs[i],-h.center.x,h.center.y,h.center.z),0)
  }
  assert.equal(repairDamage(saved.marks,marks[3].id).length,4)
  bake.marks[2].pattern.hole=7
  assert.throws(()=>normalizeDamageBake(bake),/pattern/)
  assert.deepEqual(marks,generate())
})

test('partial release, rupture, growth and mixed old and new bakes retain their identity',{skip:!stockingDetail},t=>{
  const {shell,at}=fixture(t),hit=at(.44)
  const early=growPattern(shell,[],hit,.5),opened=growPattern(shell,early,hit)
  assert.equal(early[0].kind,'run')
  assert.deepEqual(opened,growPattern(shell,[],hit))
  const large=growPattern(shell,opened,at(.45))
  assert.equal(large.length,1)
  assert.ok(large[0].pattern.hole>=5&&large[0].width>opened[0].width)
  assert.equal(large[0].id,opened[0].id)
  const old=growDamage(shell,[],at(.45,-1)),mixed=growPattern(shell,old,hit)
  assert.deepEqual(normalizeDamageBake(damageRecord(mixed)).marks,mixed)
  assert.equal(damageRecord(repairDamage(mixed,mixed[1].id)).generator,1)
  assert.throws(()=>normalizeDamageBake({...damageRecord(mixed),generator:1}),/generator/)
})

test('staged grip updates reuse the supporting stitches and leave bridging threads skinned',{skip:!stockingDetail},t=>{
  const {shell,at}=fixture(t),knit=knitSurface(),hit=at(.445)
  t.after(()=>knit.dispose())
  knit.sync(shell,item)
  assert.ok(knit.showProgress(hit,.65))
  const run=knit.runs[0]
  assert.ok(run.preview)
  knit.showProgress(hit,.86)
  assert.equal(knit.runs[0].vertices,run.vertices)
  assert.ok(knit.runs[0].progress>run.progress)
  assert.equal(knit.test.dirty,false)
  knit.tear(hit)
  assert.ok(shell.attrs.damage[hit.index]>.75)
  assert.equal(shell.cutDamage[hit.index],0)
  assert.equal(knit.runs[0].preview,false)
  knit.reset()
  assert.equal(knit.runs.length,0)
  assert.equal(shell.attrs.damage.some(Boolean),false)
})
