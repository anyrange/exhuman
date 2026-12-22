import test from 'node:test'
import assert from 'node:assert/strict'
import {liveRoutine} from '../../src/motion/preview-live.ts'
import {rig,read} from '../support/shape.mjs'
import {calculate,project} from '../../src/app/models.ts'
import {readClip} from '../../src/motion/clip.ts'
import {loadRoutine} from '../../src/motion/routines.ts'
import {createDynamics} from '../../src/dynamics/engine.ts'
import {createGarment} from '../../src/clothing/wardrobe.ts'
import {createTailored} from '../../src/clothing/tailored.ts'

const vector=()=>new Float32Array(3)
function actor(){
  const head={anchor:vector(),teeth:vector(),eyeLeft:vector(),eyeRight:vector(),lashes:vector(),raw:vector()}
  const model={head,rest:{},values:vector(),joints:vector(),rotations:Float32Array.of(0,0,0,1),
    positions:vector(),restPositions:vector()}
  const root={engine:'epic',triangles:new Uint32Array(),parents:[],regions:{},anchor:vector(),
    head:{previewState(){},motionTables(){},rawControls:['blink']}}
  for(const name of ['jointBase','jointRotation','offsets','jointIds','weights'])root[name]=vector()
  const studio={locks:{key:'fit'},prepareMotion(){},bakeInput(){return {lockKey:this.locks.key}}}
  return {model,runtime:{root},motion:{time:0},dynamics:{enabled:true},clothing:{previewSnapshot:()=>[]},
    s:{look:{hair:'studio',groom:{cut:'bob'}},attachments:{}},stage:{figure:{studio}},
    dom:{host:{parentElement:{append(){}}}}}
}

test('the live player samples the requested routine, updates pressure once per tick and rebinds after edits',async()=>{
  const ctx=actor(),poses=[],bindings=[]
  ctx.dynamics={update(source,time,seek){
    assert.deepEqual(source,{time,seek})
    return {...source,stance:1}
  }}
  const player=await liveRoutine(ctx,'quiet',(name,get,names)=>{
    assert.equal(name,'quiet')
    assert.equal(names,ctx.runtime.root.head.rawControls)
    return {length:5,fps:30}
  },(body,model,state,clip,options)=>{
    assert.equal(body,ctx.runtime.root)
    assert.equal(state,ctx.s)
    assert.equal(options.ground,false)
    bindings.push(model)
    return {pose(time,seek){poses.push([time,seek]);return {time,seek}}}
  })
  const original=ctx.model
  const first=player.pose(0)
  assert(first.routinePreview&&first.hairPlayback&&first.stance)
  assert.equal(original.hairPlayback,undefined)
  assert.equal(first.preview,undefined)
  assert.equal(player.pose(.007),null)
  assert.equal(player.pose(.007,true),first)
  player.pose(.033)
  player.pose(4)
  player.pose(0)
  ctx.model={...original}
  player.pose(0)
  assert.deepEqual(bindings,[original,ctx.model])
  assert.deepEqual(poses,[[0,true],[1/30,false],[4,true],[0,true],[0,true]])
})

test('real Standard drives fitted skin and a bound sweater without modifying the editable fit',async t=>{
  const root=await rig(),s=project('asian')
  await root.enableHead({bytes:await read('public/head/model-v1.bin')})
  const model=calculate(root,s),before=model.positions.slice(),scalp=model.head.anchor.slice()
  const body=createDynamics(root,model)
  const item=createGarment('sweater'),sweater=createTailored(root,item,{identity:()=>model})
  t.after(()=>sweater.dispose())
  sweater.update(model,item,0)
  const fitted=sweater.positions
  const ctx={model,s,runtime:{root},dynamics:{update:(source,time)=>body.step(source,s.dynamics,{},time)}}
  const get=async id=>readClip(id,await read('public/motion/'+id+'.fmo'))
  const playing=await liveRoutine(ctx,'standard',(id,_,names)=>loadRoutine(id,get,names))
  const first=playing.pose(0)
  sweater.update(first,item,0)
  const start=fitted.slice()
  const next=playing.pose(2.5)
  sweater.update(next,item,1/30)
  assert.equal(sweater.positions,fitted)
  assert.ok(fitted.every(Number.isFinite))
  assert.ok(fitted.some((x,i)=>Math.abs(x-start[i])>.005))
  assert.ok(next.dynamics.loads[1]>next.dynamics.loads[0])
  assert.deepEqual(model.positions,before)
  assert.deepEqual(model.head.anchor,scalp)
})
