import {test} from 'node:test'
import assert from 'node:assert/strict'
import {openPreview} from '../../src/motion/preview-cache.js'
import {previewDecoder} from '../../src/motion/preview-decode.js'
import {previewKey} from '../../src/motion/preview-store.js'
import {sitting} from '../../src/motion/sitting.js'

const vector=()=>new Float32Array(3)
const body={anchor:vector(),triangles:new Uint32Array()}
function sample(index){
  return {index,id:0,positions:Array.from({length:6},vector),normal:vector(),raw:vector(),joints:vector(),
    rotations:Float32Array.of(0,0,0,1),loads:[0,0],strain:[],buffer:new ArrayBuffer(0)}
}
function preview(t){
  const head={anchor:vector(),teeth:vector(),eyeLeft:vector(),eyeRight:vector(),lashes:vector(),raw:vector()}
  const model={positions:vector(),head,rest:{},values:vector(),joints:vector(),rotations:sample(0).rotations}
  const requests=[]
  const worker={postMessage(data){requests.push(data)},release(){}}
  const player=openPreview(body,model,[],worker,{...sitting,count:sitting.frames,seated:true,layouts:[{meshes:[]}]},sample(0))
  t.after(()=>player.dispose())
  return {player,requests,receive:data=>worker.onmessage({data})}
}

test('Sitting keeps time through ordinary worker latency and stalls only on a missing interval',t=>{
  const {player,requests,receive}=preview(t)
  assert.equal(player.pose(0).seated,true)
  assert.equal(requests.at(-1).index,1)
  assert.equal(player.pose(1/30),null)
  assert.equal(player.buffering,false)
  assert.equal(requests.length,1)
  receive({waiting:true})
  assert.equal(player.buffering,true)
  receive({coverage:{done:2,total:156}})
  assert.equal(player.coverage.done,2)
  assert.equal(player.buffering,true)
  receive(sample(1))
  assert.equal(player.buffering,false)
  assert.ok(player.pose(3/30))
  assert.equal(player.index,1)
  assert.equal(requests.at(-1).index,4)
})

test('Sitting scrubs ignore stale frames and reverse wraps the take',t=>{
  const {player,requests,receive}=preview(t)
  player.pose(0)
  assert.equal(player.pose(36,true,0),null)
  assert.equal(requests.at(-1).index,1080)
  receive(sample(1))
  assert.equal(player.pose(36,true,0),null)
  assert.equal(player.index,0)
  assert.equal(requests.at(-1).index,1080)
  receive(sample(1080))
  assert.ok(player.pose(36,true,0))
  assert.equal(player.index,1080)
  assert.equal(player.buffering,false)
  player.pose(0,true,-1)
  receive(sample(0))
  assert.ok(player.pose(0,true,-1))
  assert.equal(requests.at(-1).index,sitting.frames-1)
  assert.equal(requests.at(-1).direction,-1)
})

test('interpolation carries face detail and uses the next interval boundary for the final in-between',()=>{
  const keys=[sample(0),sample(3)]
  keys[0].pupil=.1
  keys[1].pupil=.7
  keys[1].positions[0][2]=.03
  const decode=previewDecoder(body,keys,[{meshes:[]}],3)
  const mid=decode({index:2})
  assert.ok(Math.abs(mid.pupil-.5)<1e-6)
  assert.ok(Math.abs(mid.positions[0][2]-.02)<1e-6)
})

test('Sitting cache is shared across start times and bake modes but separated by body-only and toe edits',async()=>{
  const input={body,model:{head:{}},state:{digits:{curl:12},sittingBodyOnly:false},items:[],template:'Sitting'}
  const id=await previewKey(input,sitting)
  assert.equal(id,await previewKey({...input,fullTake:true,startTime:47,direction:-1},sitting))
  for(const delta of [{sittingBodyOnly:true},{digits:{curl:4}}]){
    assert.notEqual(id,await previewKey({...input,state:{...input.state,...delta}},sitting))
  }
})
