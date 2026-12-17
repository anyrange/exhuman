import test from 'node:test'
import assert from 'node:assert/strict'
import {strToU8,zipSync} from 'fflate'
import {guides,N,stride,settings,validateGroom,preset,style,children} from '../../src/hair-studio/curves.js'
import {finishSolve,fitDefaults,validateGroomAsset} from '../../src/hair-studio/import.js'
import {readStyle} from '../../src/hair-studio/bake.js'
import {selectGuides} from '../../src/hair-studio/lock-groups.js'
import {motionSettings} from '../../src/motion/preview-rest-settings.js'

test('an empty selection protects every guide and a fresh subtraction starts from all',()=>{
  const first=selectGuides(undefined,[1,2,1],'Replace',4)
  const next=selectGuides(first,[0,1],'Add',4)
  assert.deepEqual(first,new Set([1,2]))
  assert.deepEqual(next,new Set([0,1,2]))
  assert.deepEqual(selectGuides(next,[2,1,0],'Remove',4),new Set())
  assert.deepEqual(selectGuides(undefined,[1],'Remove',4),new Set([0,2,3]))
  assert.deepEqual(selectGuides(undefined,[2],'Add',4),new Set([2]))
  assert.deepEqual(selectGuides(new Set(),[0],'Remove',4),new Set())
  assert.deepEqual(selectGuides(first,[3],'Replace',4),new Set([3]))
})

test('saved groups survive a style archive without changing a single fitted curve or motion input',()=>{
  const original=settings('waves')
  original.density=480
  const groom={...original,lockGroups:[{name:'Bangs',guides:[0,2,9]},{name:'Part',guides:[2,guides-1]}]}
  const archive=data=>zipSync({'style.json':strToU8(JSON.stringify({version:1,color:'#abcdef',groom:data}))})
  const loaded=readStyle(archive(groom)).groom
  assert.deepEqual(loaded,groom)
  assert.deepEqual(readStyle(archive(original)).groom,original)
  assert.deepEqual(motionSettings(loaded),motionSettings(original))
  const base=preset('waves'),roots=new Float32Array(guides*3)
  for(let i=0;i<guides;i++)roots.set(base.src.subarray(i*stride,i*stride+3),i*3)
  const initial=style(base,original,roots),edited=style(base,loaded,roots)
  assert.deepEqual(initial,edited)
  assert.deepEqual(children(base,edited,loaded),children(base,initial,original))
})

test('group validation rejects malformed names, duplicate ids and references outside a short mesh',()=>{
  const recipe=lockGroups=>({...settings(),lockGroups})
  const group={name:'Top',guides:[1,2]}
  for(const name of ['',null,' Leading','Trailing ','a\nb','x'.repeat(65)]){
    assert.throws(()=>validateGroom(recipe([{...group,name}]),false))
  }
  for(const list of [null,{},[],[3,3],[-1],[guides],[.5],['1'],[NaN],new Array(1)]){
    assert.throws(()=>validateGroom(recipe([{...group,guides:list}]),false))
  }
  for(const groups of [null,{},[null],[group,{...group,name:'top'}],
    Array.from({length:129},(_,i)=>({...group,name:'G'+i}))]){
    assert.throws(()=>validateGroom(recipe(groups),false))
  }
  const custom={...settings('custom'),pending:false,lockGroups:[group]}
  validateGroomAsset(custom,{src:new Float32Array(3*stride)})
  assert.throws(()=>validateGroomAsset(custom,{src:new Float32Array(2*stride)}),/missing hair guide/)
})

test('re-solving a mesh drops group and root IDs from the old guides without mutating the draft',()=>{
  const draft={...settings('custom'),pending:true,fit:{...fitDefaults,follow:false},
    lockGroups:[{name:'Crown',guides:[13]}],rootOffsets:Array(guides).fill(4)}
  const original=structuredClone(draft)
  const result=finishSolve(draft,{links:Uint16Array.of(0)})
  validateGroom(result,true)
  assert.ok(!Object.hasOwn(result,'lockGroups'))
  assert.ok(!Object.hasOwn(result,'rootOffsets'))
  assert.deepEqual(draft,original)
})

test('shape and refinement edits on a legacy mesh must reference existing guides',()=>{
  for(const edit of [{op:'Shape',hits:[[2,[N-1,100,0,0]]]},{op:'Refine',locks:[[2,10,0,0]]}]){
    const groom={...settings('custom'),pending:false,fit:{...fitDefaults},edits:[edit]}
    validateGroom(groom,true)
    validateGroomAsset(groom,{src:new Float32Array(3*stride)})
    assert.throws(()=>validateGroomAsset(groom,{src:new Float32Array(2*stride)}),/missing hair guide/)
  }
})
