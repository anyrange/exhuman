// @needs-assets
import test from 'node:test'
import assert from 'node:assert/strict'
import {variationPlan} from '../../src/commands/vary.ts'

const controls=[
  {area:'body',key:'height',value:170,min:135,max:220},
  {area:'body',key:'masculine-feminine',value:1.5,min:-2,max:2},
  {area:'body',key:'muscularity',value:0,min:-2.3,max:2.3},
  {area:'body',key:'fat',value:0,min:-2.7,max:2.7},
  {area:'body',key:'waist',value:64,min:60,max:130,pinned:true},
  ...['faceWidth','temples','forehead','cheekVolume','cheekbone','cheekHeight','jawWidth','chinWidth','chinLength',
    'browHeight','browArch','eyeSize','eyeSpace','eyeTilt','noseWidth','noseLength','bridge','noseDepth','mouthWidth','upperLip',
    'lowerLip','skullDepth'].map(key=>({area:'face',key,value:0,min:-100,max:100})),
]
const plan=(options={},list=controls)=>variationPlan(list,{seed:17,strength:.65,scope:'both',keep:[],ranges:{},...options})

test('a seed always gives the same person, and another seed another one',()=>{
  assert.deepEqual(plan(),plan())
  assert.notDeepEqual(plan(),plan({seed:18}))
  assert.deepEqual(Object.keys(plan().body).sort(),['fat','height','masculine-feminine','muscularity'])
  assert.equal('skullDepth' in plan().face,false)
})

test('every value stays inside its control for many seeds',()=>{
  for(let seed=0;seed<300;seed++){
    const {body,face}=plan({seed,strength:1})
    for(const [key,value] of Object.entries({...body,...face})){
      const {min,max}=controls.find(c=>c.key===key)
      assert.ok(value>=min&&value<=max,seed+' '+key+' '+value)
    }
  }
})

test('kept and pinned controls stay, and the rest does not notice',()=>{
  const all=plan(),some=plan({keep:['height','upperLip']})
  assert.equal('height' in some.body,false)
  assert.equal('upperLip' in some.face,false)
  assert.equal(some.face.eyeTilt,all.face.eyeTilt)
  assert.equal(some.body.fat,all.body.fat)
  const pinned=plan({},controls.map(c=>c.key==='fat'?{...c,pinned:true}:c))
  assert.equal('fat' in pinned.body,false)
})

test('a range moves a pinned control and one that a seed leaves alone',()=>{
  for(let seed=0;seed<50;seed++){
    const {body,face}=plan({seed,ranges:{waist:[70,75],skullDepth:[10,20]}})
    assert.ok(body.waist>=70&&body.waist<=75)
    assert.ok(face.skullDepth>=10&&face.skullDepth<=20)
  }
  assert.throws(()=>plan({ranges:{waist:[50,75]}}),/within 60..130/)
  assert.throws(()=>plan({ranges:{waist:[75,70]}}),/ascend/)
  assert.throws(()=>plan({ranges:{waist:[70,75]},keep:['waist']}),/conflicts/)
  assert.throws(()=>plan({ranges:{waist:[70,75]},scope:'face'}),/conflicts/)
})

test('scope leaves the other half alone',()=>{
  assert.deepEqual(plan({scope:'face'}).body,{})
  assert.deepEqual(plan({scope:'body'}).face,{})
})

test('seeds in a row give people as different as any others',()=>{
  const spread=key=>{
    const v=Array.from({length:40},(_,seed)=>plan({seed,strength:1})).map(({body,face})=>body[key]??face[key]??0)
    const mean=v.reduce((a,b)=>a+b)/v.length
    return Math.sqrt(v.reduce((sum,x)=>sum+(x-mean)**2,0)/v.length)
  }
  assert.ok(spread('height')>4)
  assert.ok(spread('faceWidth')>30)
  assert.ok(spread('eyeTilt')>25)
})
