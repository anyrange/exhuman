import test from 'node:test'
import assert from 'node:assert/strict'
import {head,rest,data} from '../../scripts/precision/measure.mjs'
import {fitBrowMotion} from '../../src/app/auto-align/fit-brow-motion.js'
import {browMuscles} from '../../src/head/brow-muscles.js'

const ctx={body:{head,anchor:data.anchor}}
const pose=h=>head.apply(rest,h).head.anchor.slice()
const ids=[16044,2943,...[5117,5120,5118,4050,7636,5111,4019,23051].flatMap(i=>[i,head.mirrorVertex(i)])]
const marker=(a,b,id)=>({id,delta:[0,1,2].map(k=>(b[id*3+k]-a[id*3+k])*1000)})
const fixture=preset=>({
  look:{browColor:'#3e2224',browDensity:65},
  head:{preset,anatomy:{left:{hairHead:20,browInnerY:4}},expression:{smile:.12},rawExpression:{jawOpen:.05}}
})
function localError(a,b,rest){
  // A dense patch, excluding every marker used to solve.
  let count=0,error=0
  for(let k=0;k<a.length;k+=3){
    if(ids.includes(k/3)||rest[k+2]<.09||Math.abs(rest[k])>.063||rest[k+1]<1.619||rest[k+1]>1.652)continue
    count++
    for(let c=0;c<3;c++)error+=((a[k+c]-b[k+c])*1000)**2
  }
  assert.ok(count>100)
  return Math.sqrt(error/count)
}

test('sparse markers drive a reusable expression and reproduce held-out tissue motion',async()=>{
  for(const [preset,activation] of [
    ['neutral',{frontalLateralL:.85,frontalMedialL:.6}],
    ['kai',{corrugatorR:.78,depressorBrowR:.4,procerus:.32}],
    ['lena',{orbitalSqueezeL:.8,orbitalSqueezeR:.46}]
  ]){
    const state=fixture(preset),snapshot=structuredClone(state)
    const neutral={...state.head,tissue:true}
    const a=pose(neutral),target={...neutral,expression:{...neutral.expression,...activation}},b=pose(target)
    assert.notDeepEqual(b,pose({...target,tissue:false}),'exercise the physical solve')
    const observations=ids.map(id=>marker(a,b,id))
    observations.push({id:2949,delta:[0,-12,0],confidence:0})
    const {state:fit,info}=await fitBrowMotion(ctx,state,{observations})
    assert.deepEqual(state,snapshot)
    assert.ok(info.changed>0,info.reason)
    assert.equal(info.samples,ids.length)
    assert.equal(fit.look,state.look)
    assert.equal(fit.head.anatomy,state.head.anatomy)
    assert.equal(fit.head.tissue,true)
    assert.equal(fit.head.expression.smile,.12)
    assert.deepEqual(fit.head.rawExpression,{jawOpen:.05})
    for(const [key] of browMuscles){
      const value=fit.head.expression[key]??0
      assert.ok(value>=0&&value<=1)
    }
    const predicted=pose(fit.head)
    assert.ok(localError(predicted,b,a)<.25*localError(a,b,a),preset)
    assert.deepEqual(head.neutral(fit.head).head,head.neutral(state.head).head)
  }
})

// Frontal orthographic landmark streams with different crops and camera roll.
function photo(anchor,scale=1,roll=0,retry=false){
  const points=[]
  function add(index,id,offset=0){
    const x=anchor[3*id],y=anchor[3*id+1]-1.6+offset
    points[index]={x:scale*(x*Math.cos(roll)-y*Math.sin(roll))+.04,
      y:scale*(y*Math.cos(roll)+x*Math.sin(roll))-.05,confidence:1}
  }
  for(const [id,l,r] of [[3896,263,33],[4009,362,133],[5117,336,107],[5120,334,105],
    [5118,300,70],[5117,285,55],[5120,282,52],[5118,276,46]]){
    const offset=[285,282,276].includes(l)?-.003:0
    add(retry?r:l,id,offset);add(retry?l:r,head.mirrorVertex(id),offset)
  }
  add(1,17088);add(2,17148);add(9,16044)
  return {points,retry}
}

test('paired fronts remove rigid image changes, recover side and ignore color',async()=>{
  const state=fixture('neutral'),a=pose({...state.head,tissue:true})
  const b=pose({...state.head,tissue:true,expression:{...state.head.expression,frontalMedialL:.88,frontalLateralL:.86}})
  const neutral=photo(a),target=photo(b,1.8,.15,true)
  const result=await fitBrowMotion(ctx,state,{neutral,target})
  assert.ok(result.info.changed,result.info.reason)
  const m=result.state.head.expression
  assert.ok(m.frontalMedialL>.3&&m.frontalLateralL>.3)
  assert.ok((m.frontalMedialR??0)<.2)
  const recolored=await fitBrowMotion(ctx,{...state,look:{browColor:'#00ff00',browDensity:1}},{neutral,target})
  assert.deepEqual(recolored.state.head.expression,m)
})

test('insufficient, rigid-only and inconsistent pairs leave the authored face alone',async()=>{
  const state=fixture('neutral'),a=pose(state.head)
  const neutral=photo(a),still=photo(a,2,.17,true),mismatch=photo(a),occluded=photo(a)
  mismatch.points[1].x+=.01
  occluded.points[334].confidence=occluded.points[336].confidence=0
  for(const input of [{neutral},{neutral,target:still},{neutral,target:mismatch},{neutral,target:occluded},
    {observations:ids.map(id=>({id,delta:[0,2,0],confidence:.05}))},
    {observations:ids.map(()=>({id:5117,delta:[0,2,0]}))}]){
    const {state:result,info}=await fitBrowMotion(ctx,state,input)
    assert.equal(result,state)
    assert.equal(info.changed,0)
    assert.ok(info.reason)
  }
})

test('bidirectional tracking rejects detector jitter on stationary high-contrast photo patches',async()=>{
  const state=fixture('neutral'),a=pose(state.head)
  const neutral=photo(a,3),target=photo(a,3)
  // A repeatable textured chart at two exposures. The detector, and only
  // the detector, places the second contour 1.8 mm higher.
  const width=600,height=600,pixels=new Uint8ClampedArray(4*width*height)
  for(let i=0;i<pixels.length;i+=4){
    const x=(i/4)%width,y=Math.floor(i/4/width)
    pixels[i]=pixels[i+1]=pixels[i+2]=Math.round(90+30*Math.cos(x/5)+35*Math.sin(y/4))
    pixels[i+3]=255
  }
  neutral.photo={width,height,ratio:1,data:pixels}
  target.photo={...neutral.photo,data:pixels.map(v=>.8*v+10)}
  for(const id of [336,334,300,285,282,276])target.points[id].y+=.0054
  const result=await fitBrowMotion(ctx,state,{neutral,target})
  assert.equal(result.info.changed,0)
  assert.match(result.info.reason,/No clear change/)
})
