import test from 'node:test'
import assert from 'node:assert/strict'
import {Vector3} from 'three'
import {rig} from '../../scripts/qa/shape.mjs'
import {project,calculate} from '../../src/app/models.js'
import {addGarmentPreset} from '../../src/clothing/atelier.js'
import {createFitted} from '../../src/clothing/fitted.js'
import {garmentTests} from '../../src/clothing/garment-tests.js'
import {normalizeWardrobe,packWardrobe} from '../../src/clothing/wardrobe.js'
import {prepareContacts} from '../../src/clothing/contact.js'

const body=await rig()
const model=calculate(body,project('asian'))
function fixture(t){
  const s=project('asian')
  const item=addGarmentPreset(s,'tights')
  const changes=[],records=new Map(),errors=[]
  const ctx={s,notify(){},error:e=>errors.push(e),edit(write){
    changes.push(structuredClone(s.wardrobe))
    write(s)
    update()
  }}
  const editor=garmentTests(ctx,{records,selected:()=>item,canInteract:()=>true,dragging:()=>false,redraw:()=>update()})
  const g=createFitted(body,item)
  t.after(()=>g.dispose())
  records.set(item.id,{instance:g,item})
  function update(n=1){
    g.useTest(editor.session(item))
    for(let i=0;i<n;i++)g.update(model,item,1/60)
  }
  update()
  const point=new Vector3()
  let pick,dist=Infinity
  const {ref,count,keys,part}=g.shell
  for(let i=0;i<count;i++){
    if(keys[part[i]]!=='leg')continue
    const d=point.fromArray(ref,3*i).distanceToSquared(new Vector3(.1,.34,.08))
    if(d<dist){dist=d;pick={index:i,region:'leg',side:'l',center:point.clone()}}
  }
  const target=new Vector3().fromArray(g.positions,pick.index*3)
    .addScaledVector(new Vector3().fromArray(g.shell.normal,pick.index*3),.19)
  return {ctx,item,editor,g,pick,target,update,changes,errors}
}

test('test, bake, repair, reset and restore affect one garment and preserve committed output',t=>{
  const {ctx,item,editor,g,pick,update,changes,errors}=fixture(t)
  const file=()=>normalizeWardrobe(JSON.parse(JSON.stringify(packWardrobe(ctx.s.wardrobe)))).items.find(i=>i.id===item.id)
  const test=editor.session(item)
  assert.equal(g.tear(pick),true)
  update()
  assert.equal(file().damageBake,undefined)
  assert.equal(editor.damageStatus().canBake,true)
  assert.equal(g.isOpen(pick),true)
  const draftPixels=g.damage.slice()
  g.useTest(null)
  g.update(model,item)
  assert.equal(g.tears,0)
  assert.equal(g.damage.some(d=>d>0),false)
  assert.equal(test.dirty,true)
  update()
  assert.deepEqual(g.damage,draftPixels)
  editor.bakeDamage()
  assert.deepEqual(errors,[])
  assert.equal(changes.length,1)
  assert.equal(editor.damageStatus().dirty,false)
  assert.deepEqual(file().damageBake,item.damageBake)
  assert.equal(file().damageBake.marks[0].side,'l')
  assert.deepEqual(g.damage,draftPixels)
  item.regions.leg.damage.enabled=false
  assert.equal(g.tear(pick),false)
  assert.equal(prepareContacts(ctx.s.wardrobe,()=>g).patches.length,1)
  assert.ok(g.repairMesh)
  assert.ok(g.canRepair(pick))
  assert.ok(g.repair(pick))
  update()
  assert.equal(g.tears,0)
  assert.equal(file().damageBake.marks.length,1)
  assert.equal(prepareContacts(ctx.s.wardrobe,()=>g).patches.length,0)
  g.reset()
  update()
  assert.equal(g.tears,1)
  editor.restoreIntact()
  assert.equal(g.tears,0)
  assert.equal(file().damageBake,undefined)
  assert.equal(changes.length,2)
  assert.equal(changes[1].items.find(i=>i.id===item.id).damageBake.marks.length,1)
})

test('Clothing playback keeps test damage separate until the user stops and bakes',t=>{
  const {ctx,item,editor,g,pick,update,changes}=fixture(t)
  ctx.motion={clothing:true}
  assert.ok(g.tear(pick))
  update()
  assert.equal(editor.damageStatus().canReset,true)
  assert.equal(editor.damageStatus().canBake,false)
  editor.bakeDamage()
  assert.equal(item.damageBake,undefined)
  assert.equal(changes.length,0)
  ctx.motion.clothing=false
  assert.equal(editor.damageStatus().canBake,true)
  editor.bakeDamage()
  assert.equal(item.damageBake.marks.length,1)
  ctx.motion.clothing=true
  editor.restoreIntact()
  assert.equal(item.damageBake.marks.length,1)
  assert.equal(changes.length,1)
})

test('Staged holds cancel safely, leave partial runs and release once at full rupture',t=>{
  const {g,editor,pick,target,update,item}=fixture(t)
  assert.equal(item.damageProfile,'staged')
  item.regions.leg.damage.hold=.3
  g.pull(pick,target)
  update(10)
  assert.ok(g.damage.some(d=>d>0))
  g.release()
  update(30)
  assert.equal(g.tears,0)
  g.pull(pick,target)
  update(13)
  g.release(true)
  update(30)
  assert.equal(editor.hasDraft(),false)
  g.pull(pick,target)
  update(13)
  g.release()
  update(30)
  assert.equal(editor.damageStatus().runs,1)
  const run=g.test.marks[0]
  g.pull(pick,target)
  update(19)
  assert.equal(g.test.marks[0].id,run.id)
  assert.equal(g.test.marks[0].kind,'opening')
  const frozen=structuredClone(g.test.marks)
  for(let i=0;i<30;i++){g.pull(pick,target);update()}
  assert.deepEqual(g.test.marks,frozen)
  assert.equal(g.pin(pick,true),false)
  g.release()
  update(15)
  assert.equal(g.active,false)
  assert.equal(editor.damageStatus().canBake,true)
  assert.equal(g.tearFields().length,1)
  assert.equal(g.gripContacts().length,0)
})

test('a pin, incompatible cut or failed edit cannot publish an invalid draft',t=>{
  const {ctx,g,editor,item,pick,update,changes}=fixture(t)
  g.pin(pick,true)
  g.tear(pick)
  assert.equal(g.pinCount,0)
  assert.equal(g.pin(pick,true),false)
  const anchor={index:0,center:new Vector3().fromArray(g.shell.ref)}
  g.pin(anchor,true)
  editor.bakeDamage()
  assert.equal(changes.length,0)
  g.pin(anchor,false)
  item.side='right'
  update()
  assert.equal(g.suspended,true)
  assert.equal(g.tears,0)
  assert.equal(editor.damageStatus().canBake,false)
  item.side='both'
  update()
  assert.equal(g.tears,1)
  assert.equal(editor.damageStatus().canBake,true)
  ctx.edit=()=>{}
  editor.bakeDamage()
  assert.equal(editor.hasDraft(),true)
  assert.equal(g.tears,1)
  assert.equal(item.damageBake,undefined)
})
