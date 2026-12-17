import {test} from 'node:test'
import assert from 'node:assert/strict'
import {rig} from '../../scripts/qa/shape.mjs'
import {project,calculate} from '../../src/app/models.js'
import {stateFor} from '../../src/app/runtime.js'
import {bundle,normalizeProject,readProject} from '../../src/app/storage.js'
import {contactDetector} from '../body/contact.mjs'

const b=await rig()
const posed={...project('asian'),pose:'asianReference'}
test('Kawaii keeps Fitted T available and poses both hands independently',async()=>{
  const original=stateFor('asian','epic')
  assert.equal(original.pose,'asianFitted')
  const standing=calculate(b,original).positions.slice()
  const s={...original,pose:'kawaii'}
  assert.equal(b.poses[s.pose],'Kawaii')
  assert.deepEqual(await readProject(await bundle(s)),s)
  const {joints}=calculate(b,s)
  const joint=name=>{
    const i=3*b.jointNames.indexOf(name)
    return joints.slice(i,i+3)
  }
  const [hx,hy,hz]=joint('head')
  const index=joint('index_03_r'),middle=joint('middle_03_r')
  // The V opens beside the right cheek, in front of the face.
  assert.ok(index[0]<hx-.06&&index[0]>hx-.14&&index[2]>hz+.1)
  assert.ok(middle[1]>hy&&middle[1]>index[1]+.035&&middle[0]<index[0]-.015)
  for(const digit of ['ring','pinky'])assert.ok(joint(digit+'_03_r')[1]<index[1])
  assert.ok(joint('lowerarm_r')[0]<joint('hand_r')[0]-.09)
  assert.ok(Math.abs(joint('hand_l')[1]-joint('upperarm_l')[1])<.06)
  assert.ok(joint('lowerarm_l')[1]<joint('hand_l')[1]-.15)
  for(const side of ['_l','_r']){
    const knee=joint('calf'+side),ankle=joint('foot'+side)
    assert.ok(Math.abs(knee[0])<Math.abs(ankle[0])&&knee[2]>ankle[2]+.04)
  }
  const zero=calculate(b,{...s,amount:0}).positions.slice()
  assert.deepEqual(zero,calculate(b,{...original,pose:'a'}).positions)
  assert.deepEqual(calculate(b,original).positions,standing)
})

test('Pose stays independent from body and manual joint offsets',()=>{
  assert.deepEqual(normalizeProject(posed),posed)
  assert.equal(normalizeProject({...project(undefined,'momentum'),pose:posed.pose}).pose,'relaxed')
  for(const preset of ['asian','neutral']){
    const s=project(preset)
    const t=calculate(b,{...s,pose:'t'}),original=t.positions.slice()
    const m=calculate(b,{...s,pose:posed.pose}),applied=m.positions.slice()
    assert.deepEqual(m.raw,t.raw)
    assert.deepEqual(m.restPositions,t.restPositions)
    assert.deepEqual(m.restJoints,t.restJoints)
    assert.deepEqual(m.values,t.values)
    assert.notDeepEqual(applied,original)
    assert.deepEqual(calculate(b,{...s,pose:'t'}).positions,original)
    const rest=calculate(b,{...s,pose:'a'}).positions.slice()
    assert.deepEqual(calculate(b,{...s,pose:posed.pose,amount:0}).positions,rest)
    const right=b.jointNames.indexOf('hand_r')*3
    const hands=calculate(b,{...s,pose:posed.pose}).joints.slice()
    const edit=calculate(b,{...s,pose:posed.pose,angles:{lowerarm_l:[0,0,10]}})
    assert.deepEqual(edit.joints.slice(right,right+3),hands.slice(right,right+3))
    assert.notDeepEqual(edit.positions,applied)
  }
})
test('Both feet stay grounded and the new pose clears the body throughout the sampled range',()=>{
  const contacts=contactDetector({anchor:b.anchor,indices:b.triangles,baseIndex:Uint32Array.from({length:b.vertexCount},(_,i)=>i)})
  for(const amount of [0,25,50,75,100]){
    const {positions:p}=calculate(b,{...posed,amount})
    const low=[Infinity,Infinity]
    for(let i=0;i<p.length;i+=3)if(b.anchor[i+1]<.13){
      const side=Number(b.anchor[i]<0)
      low[side]=Math.min(low[side],p[i+1])
    }
    assert.ok(low.every(y=>Math.abs(y)<.0002))
    const outside=contacts(p).filter(pair=>pair.some(i=>b.anchor[b.triangles[3*i]*3+1]<1.47))
    assert.equal(outside.length,0,'Pose strength '+amount)
  }
})
