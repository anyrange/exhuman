import {test} from 'node:test'
import assert from 'node:assert/strict'
import {stateFor} from '../../src/app/runtime.ts'
import {poses} from '../../src/epic/index.ts'
import {poseChoices,project} from '../../src/app/models.ts'
import {normalizeProject} from '../../src/app/storage.ts'

test('Petite starts with 0.70 teeth whiteness and preserves saved edits',()=>{
  const state=stateFor('asian')
  assert.equal(state.look.creatorDental.Whiteness,.70)
  state.look.creatorDental.Whiteness=0
  assert.equal(normalizeProject(state).look.creatorDental.Whiteness,0)
  assert.equal(stateFor('neutral').look.creatorDental,undefined)
})

test('pose pickers omit only Sitting while saved seated projects still load',()=>{
  const {sitting,...remaining}=poses
  assert.equal(sitting,'Sitting')
  assert.deepEqual(poseChoices(poses),Object.entries(remaining))
  assert.equal(normalizeProject({...project(),pose:'sitting'}).pose,'sitting')
})

test('retired bodies cannot be opened as templates, saves or blend sources',()=>{
  const legacy=['petite','muse','dancer','athlete','balanced','power','statuesque','soft','compact','classic']
  for(const preset of legacy){
    assert.equal(stateFor(preset).preset,'asian')
    assert.throws(()=>normalizeProject({preset}),/unavailable preset/)
    assert.throws(()=>normalizeProject({engine:'epic',preset}),/unavailable preset/)
    assert.throws(()=>normalizeProject({...project(),layers:[{sources:[{key:preset,weight:1}]}]}),/unavailable preset/)
  }
  const old={...project(),blend:{key:'athlete',amount:0,region:'Whole'}}
  assert.deepEqual(normalizeProject(old).blend,project().blend)
  old.blend.amount=50
  assert.throws(()=>normalizeProject(old),/unavailable preset/)
  assert.throws(()=>normalizeProject({preset:'unknown'}),/unavailable preset/)
})

test('a fitted profile with its own station grid survives repeated saves without legacy shaping',()=>{
  const sections={units:1000,armOffset:0,rows:[[0,0,0,0],[460,-3,1,0],[673,-4,-1,0],[1000,0,0,0]]}
  const input={preset:'asian',custom:true,clean:false,detail:{sections}}
  const state=normalizeProject(normalizeProject(input))
  assert.deepEqual(state.detail,{sections})
  assert.equal(state.custom,true)
  assert.equal(state.clean,false)
  assert.notEqual(state.detail.sections.rows,sections.rows)
  for(const broken of [{units:0},{armOffset:100},{rows:[[0,0,0,0],[0,0,0,0]]}]){
    assert.throws(()=>normalizeProject({...input,detail:{sections:{...sections,...broken}}}),/Invalid/)
  }
})

test('a project of the body engine exhuman does not have says so',()=>{
  assert.throws(()=>normalizeProject({...project(),engine:'momentum'}),/another body engine/)
})
