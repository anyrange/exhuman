import test from 'node:test'
import assert from 'node:assert/strict'
import {rig} from '../support/shape.mjs'
import {skipWithoutAssets} from '../support/assets.mjs'
import {calculate,project} from '../../src/app/models.ts'
import {normalizeProject} from '../../src/app/storage.ts'
import {createPoser} from '../../src/posing/index.ts'
import {fullKeys,madeClip} from '../../src/motion/made.ts'
import {recipes} from '../../src/motion/recipes.ts'

const base={pose:'relaxed',amount:100,angles:{}}

test('a key keeps what the keys before it set, and a pose starts the body afresh',()=>{
  const [first,second,third]=fullKeys([
    {time:0,joints:{head:[1,2,3]},expression:'smile',lift:'left',move:[2,0,0]},
    {time:1,joints:{hand_r:[4,5,6]},gaze:[.5,0],heel:{right:10}},
    {time:2,pose:'t'},
  ],base)
  assert.deepEqual(first.lifted,{left:true,right:false})
  assert.deepEqual(second.joints,{head:[1,2,3],hand_r:[4,5,6]})
  assert.deepEqual(second.move,[.02,0,0])
  assert.equal(second.expression.lookX,.5)
  assert.ok(second.expression.smile>0)
  assert.equal(second.heel.right,10)
  assert.deepEqual([third.pose,third.joints,third.move,third.heel.right],['t',{},[0,0,0],0])
  assert.ok(third.expression.smile>0)
})

const b=skipWithoutAssets?null:await rig()

/** Where the joints are over a clip, on the body of `preset`. */
function player(recipe,preset){
  const s=project(preset),m=calculate(b,s)
  const root={...b,head:null}
  const rest={...m.rest,joints:m.restJoints.slice(),rotations:m.restRotations.slice(),positions:m.rest.positions.slice()}
  const clip={bind:madeClip('test',recipe,s,{...root,head:{}}).bind}
  const binder=clip.bind(root,rest),solve=createPoser({...b,...m.skin,poseSkin:null})
  return {
    travel:binder.travel,
    at(t,names){
      const d=new Float64Array(9*b.jointNames.length)
      binder(t,d)
      assert.ok(d.every(Number.isFinite))
      const {joints}=solve(rest,'a',{channels:d,clearance:false,ground:false})
      return names.map(name=>[...joints.slice(3*b.jointNames.indexOf(name),3*b.jointNames.indexOf(name)+3)])
    },
  }
}
const apart=(a,c)=>Math.hypot(...a.map((v,i)=>v-c[i]))

test('feet that stand do not slide, on two bodies',{skip:skipWithoutAssets},()=>{
  const recipe={loop:false,seconds:1.5,keys:[
    {time:0,pose:'relaxed'},{time:.6,move:[4,-14,0],joints:{spine_02:[0,0,-20]}},{time:1.5,pose:'relaxed'}]}
  for(const preset of ['asian','neutral']){
    const {at}=player(recipe,preset),feet=['foot_l','foot_r','ball_l','ball_r']
    const start=at(0,feet)
    for(let t=.1;t<1.5;t+=.1)for(const [i,p] of at(t,feet).entries())assert.ok(apart(p,start[i])<.001,feet[i]+' at '+t)
    assert.ok(at(0,['pelvis'])[0][1]-at(.6,['pelvis'])[0][1]>.13)
  }
})

test('the walk closes its loop, and the foot on the floor moves back at the speed of the walk',{skip:skipWithoutAssets},()=>{
  const {seconds}=recipes.walk,{at,travel}=player(recipes.walk,'asian')
  const speed=travel[2]/seconds
  assert.ok(speed>.9&&speed<1.7,'speed '+speed)
  assert.ok(Math.abs(travel[0])<.005)
  const all=['pelvis','head','hand_l','hand_r','foot_l','foot_r']
  for(const [i,p] of at(0,all).entries())assert.ok(apart(p,at(seconds-1e-6,all)[i])<.001,all[i])
  // The right foot is flat from the second key to shortly after the third.
  for(const t of [.16,.2,.24]){
    const [p]=at(t,['ball_r']),[q]=at(t+.02,['ball_r'])
    assert.ok(Math.abs((p[2]-q[2])/.02-speed)<.03,'slides at '+t)
    assert.ok(Math.abs(p[1]-q[1])<.001)
  }
})

test('made clips are saved with a project, and damaged ones are refused',{skip:skipWithoutAssets},()=>{
  const {about,...nod}=recipes.lookAround
  const saved=JSON.parse(JSON.stringify({...project('asian'),animations:{nod}}))
  assert.deepEqual(normalizeProject(saved).animations,{nod})
  assert.equal('animations' in normalizeProject(JSON.parse(JSON.stringify(project('asian')))),false)
  assert.throws(()=>normalizeProject({...saved,animations:{nod:{...nod,keys:[{time:0}]}}}),/animation clips are invalid/)
  assert.throws(()=>normalizeProject({...saved,animations:{'../x':nod}}),/animation clips are invalid/)
})
