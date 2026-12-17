import {test} from 'node:test'
import assert from 'node:assert/strict'
import {rig} from '../../scripts/qa/shape.mjs'
import {calculate,project} from '../../src/app/models.js'
import {applyPetiteFit} from '../../src/survey/petite-fit.js'
import {createGarment} from '../../src/clothing/wardrobe.js'
import {createTailored} from '../../src/clothing/tailored.js'
import {addGarmentPreset} from '../../src/clothing/atelier.js'
import {bundle,readProject} from '../../src/app/storage.js'

const body=await rig()
test('a saved sweater with the former waist chain loads as knit only',()=>{
  const item=createGarment('sweater',{region:'chain',regions:{
    chain:{name:'Waist chain',fit:{scale:100,offset:5}},
    cuffs:{fit:{length:115}}
  }})
  assert.equal(item.region,'whole')
  assert.equal(item.regions.cuffs.fit.length,115)
  assert.equal(Object.hasOwn(item.regions,'chain'),false)
  const model=calculate(body,applyPetiteFit(project('asian')))
  const piece=createTailored(body,item)
  try{
    piece.update(model,item,0)
    assert.deepEqual(new Set(piece.bakeInput().input.groups.map(g=>g.name)),
      new Set(['bodice','neckline','waistband','sleeves','cuffs']))
  }finally{piece.dispose()}
})

for(const type of ['jacket','sweater'])test(type+' follows the fitted character, bends, returns, and releases its pins',()=>{
  const state=applyPetiteFit(project('asian')),model=calculate(body,state)
  const item=createGarment(type),piece=createTailored(body,item,{identity:()=>model})
  piece.update(model,item,0)
  const mesh=piece.group.children[0],base=piece.positions.slice()
  assert(base.every(Number.isFinite))
  assert(mesh.geometry.index.array.every(i=>i<base.length/3))
  assert.deepEqual(new Set(mesh.material.map(m=>m.name)),new Set(Object.keys(item.regions).filter(k=>k!=='whole')))
  const id=base.findIndex((x,k)=>k%3===0&&x>.5)/3
  assert(id>=0)
  const hold=base.slice(id*3,id*3+3)
  hold[1]+=.03
  piece.pull(id,hold)
  piece.update(model,item,1/60)
  piece.pin(id,true)
  piece.release()
  piece.update(model,item,1/60)
  assert(piece.diagnostics().strain>0)
  assert.equal(piece.pinIndices()[0],id)
  piece.reset()
  piece.update(model,item,1/60)
  assert.deepEqual(piece.positions,base)
  const pose=calculate(body,{...state,pose:'a'})
  piece.update(pose,item,1/60)
  assert(piece.positions.every(Number.isFinite))
  assert(piece.positions[3*id+1]<base[3*id+1]-.12)
  const back=calculate(body,state)
  piece.update(back,item,1/60)
  assert.deepEqual(piece.positions,base)
  piece.dispose()
  assert.equal(piece.group.children.length,0)
})
test('the skirt and tights presets retain fold settings, a plain woven hem and independent toe coverage',async()=>{
  const state=applyPetiteFit(project('asian'))
  const tights=addGarmentPreset(state,'tights')
  const skirt=addGarmentPreset(state,'pleats')
  const saved=await readProject(await bundle(state))
  const [pleats,knit]=saved.wardrobe.items
  assert.equal(pleats.pattern.pleats.count,skirt.pattern.pleats.count)
  assert.equal(pleats.regions.front.material.stripedHem,false)
  assert.equal(pleats.regions.back.material.stripeGap,4)
  assert.equal(knit.regions.band.fit.highTop,true)
  assert.equal(knit.regions.toe.material.opacity,tights.regions.toe.material.opacity)
  assert.notEqual(knit.regions.leg.material.opacity,knit.regions.toe.material.opacity)
})
