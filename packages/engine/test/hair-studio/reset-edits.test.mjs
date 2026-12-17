import test from 'node:test'
import assert from 'node:assert/strict'
import {strToU8,zipSync} from 'fflate'
import {N,guides,stride,settings,validateGroom,preset,style,accentMask} from '../../src/hair-studio/curves.js'
import {fiberKey,commitTrim} from '../../src/hair-studio/trim.js'
import {fitDefaults} from '../../src/hair-studio/import.js'
import {readStyle} from '../../src/hair-studio/bake.js'
import {planEditReset} from '../../src/hair-studio/reset-edits.js'
import {motionSettings} from '../../src/motion/preview-rest-settings.js'

const base=preset('waves'),zones=Uint8Array.of(1,1,2)
const reopen=groom=>readStyle(zipSync({'style.json':strToU8(JSON.stringify({version:1,color:'#564332',groom}))})).groom
function mixed(ids=[0,1,2]){
  const groom={...settings(),strandDetail:true,accent:'#564332',rootLength:21,
    lockGroups:[{name:'Crown',guides:[1,2]}],rootOffsets:Array(guides).fill(0)}
  for(const id of ids)groom.rootOffsets[id]=id+1
  const shape=()=>({op:'Shape',hits:ids.map(id=>[id,[N-1,120,0,-10]])})
  const stroke=op=>({op,hits:ids.map(id=>[id,.7]),t:.8,delta:[.004,0,0]})
  groom.edits=[shape(),stroke('Comb'),stroke('Smooth'),shape(),stroke('Tint'),stroke('Untint'),
    stroke('Grow'),stroke('Cut'),stroke('Grab'),stroke('Pin'),stroke('Puff'),
    {op:'Refine',locks:ids.map(id=>[id,5,10,1])}]
  commitTrim(groom,ids.flatMap(id=>[[id,7.5],[guides+id,14]]))
  return groom
}

test('after reopening, reset only the intersection of the named group and section',()=>{
  const groom=reopen(mixed()),prior=structuredClone(groom)
  const filter={guideFilter:new Set(groom.lockGroups[0].guides),zone:1}
  const plan=planEditReset(groom,base,zones,filter,'All')
  assert.deepEqual(groom,prior)
  assert.equal(plan.count,1)
  assert.equal(plan.affected,1)
  assert.equal(plan.motion,true)
  const oldHits=groom.edits[0].hits
  plan.apply(groom)
  assert.deepEqual(reopen(groom),mixed([0,2]))
  assert.equal(oldHits.length,3)
  assert.strictEqual(groom.edits[0].hits[1],oldHits[2])
  const roots=new Float32Array(guides*3)
  for(let i=0;i<guides;i++)roots.set(base.src.subarray(i*stride,i*stride+3),i*3)
  const a=style(base,prior,roots),b=style(base,groom,roots),plain=style(base,settings(),roots)
  for(let id=0;id<3;id++){
    const segment=out=>out.slice(id*stride,(id+1)*stride)
    assert.deepEqual(segment(b.out),segment(id===1?plain.out:a.out))
    assert.equal(b.holds[id],id===1?plain.holds[id]:a.holds[id])
    assert.equal(accentMask(groom)[id],id===1?0:accentMask(prior)[id])
  }
})

test('each category removes only its rows, and cosmetic changes preserve motion inputs',()=>{
  const types={Shape:['Shape'],Comb:['Comb','Grab'],Grow:['Grow'],Puff:['Puff'],Smooth:['Smooth'],
    Cut:['Cut','Scissors'],Pin:['Pin'],Tint:['Tint','Untint'],Refine:['Refine'],Roots:[]}
  for(const [kind,remove] of Object.entries(types)){
    const groom=mixed(),expected=structuredClone(groom),before=motionSettings(groom)
    const plan=planEditReset(groom,base,zones,{},kind)
    assert.equal(plan.affected,3)
    plan.apply(groom)
    expected.edits=expected.edits.filter(edit=>!remove.includes(edit.op))
    if(kind==='Roots')delete expected.rootOffsets
    assert.deepEqual(groom,expected,kind)
    validateGroom(groom,false)
    assert.equal(plan.motion,kind!=='Tint'&&kind!=='Roots')
    if(plan.motion)assert.notDeepEqual(motionSettings(groom),before)
    else assert.deepEqual(motionSettings(groom),before)
  }
})

test('an empty scope or repeat reset is a no-op, and All checks only affected edits for motion',()=>{
  const groom=mixed([1]),edits=groom.edits,roots=groom.rootOffsets
  for(const ui of [{guideFilter:new Set()},{zone:2},{guideFilter:new Set([0,2]),zone:1}]){
    const plan=planEditReset(groom,base,zones,ui,'All')
    assert.equal(plan.affected,0)
    assert.equal(plan.motion,false)
    plan.apply(groom)
    assert.strictEqual(groom.edits,edits)
    assert.strictEqual(groom.rootOffsets,roots)
  }
  groom.edits.push({op:'Tint',hits:[[0,.5]],t:0,delta:[0,0,0]})
  groom.rootOffsets[0]=.5
  const cosmetic=planEditReset(groom,base,zones,{guideFilter:new Set([0])},'All')
  assert.equal(cosmetic.motion,false)
  cosmetic.apply(groom)
  assert.deepEqual(groom,mixed([1]))
  planEditReset(groom,base,zones,{},'All').apply(groom)
  assert.deepEqual(groom.edits,[])
  assert.ok(!Object.hasOwn(groom,'rootOffsets'))
  assert.equal(planEditReset(groom,base,zones,{},'All').affected,0)
  validateGroom(groom,false)
})

test('cuts map through original imported rows even when all selected followers are hidden at low density',()=>{
  const imported={src:new Float32Array(3*stride),links:Uint16Array.of(2,1,1,0,2,1),
    fibers:new Float32Array(6*stride),follicleIds:Uint16Array.of(1,1,1,1,1,1)}
  const groom={...settings('custom'),fit:{...fitDefaults},density:2,pending:false,strandOnly:true,endHeight:1390,tipVariation:5}
  commitTrim(groom,Array.from(imported.links.keys(),key=>[key,key+1]))
  const before=structuredClone(groom)
  planEditReset(groom,imported,zones,{guideFilter:new Set([1])},'Cut').apply(groom)
  assert.deepEqual(groom,{...before,edits:[{op:'Scissors',cuts:[0,1,3,4,4,5]}]})
  validateGroom(groom,true)
})

test('both procedural key layouts keep every other guide’s cuts as density changes',()=>{
  for(const cut of ['waves','cascade']){
    const groom=settings(cut),source={cut,src:new Float32Array(3*stride)},expected=[]
    for(let i=0;i<11;i++){
      const id=cut==='cascade'?Math.floor(i*3/11):i%3
      const key=fiberKey(source,11,i)
      commitTrim(groom,[[key,5]])
      if(id!==1)expected.push(key,5)
    }
    groom.density=5
    planEditReset(groom,source,zones,{guideFilter:new Set([1])},'Cut').apply(groom)
    assert.deepEqual(groom.edits,[{op:'Scissors',cuts:expected}])
    validateGroom(groom,false)
  }
})
