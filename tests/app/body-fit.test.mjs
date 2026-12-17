import {test} from 'node:test'
import assert from 'node:assert/strict'
import {Vector3} from 'three'
import {rig} from '../../scripts/qa/shape.mjs'
import {calculate,project} from '../../src/app/models.js'
import {cameraForReference} from '../../src/app/reference-camera.js'
import {cameraDefaults} from '../../src/app/reference-data.js'
import {createView} from '../../src/app/auto-align/features.js'
import {fitBody} from '../../src/app/auto-align/fit-body.js'
import {supportFeet} from '../../src/app/auto-align/contact.js'
import {improvesOutline} from '../../src/app/auto-align/silhouette.js'

// Render known controls through the editor camera without involving
// MediaPipe. Use independent barycentric coverage for the test masks.
const body=await rig()
const initial={...project('asian'),pose:'t'}
const model=s=>calculate(body,s)
const height=1.95,y=-.08
const ctx={body,fitIdentity:(_,s)=>model(s),bounds:body.native.ranges(initial.ranges),
  stage:{figure:{group:{position:new Vector3()},geometry:{boundingBox:{max:{y:1.75}}}}}}
function observation(m,angle,lens,manual=false,scope='both'){
  const camera=cameraForReference()(angle,lens,1000,1000,1000,500,500)
  const pixel=(array,id)=>{
    const v=new Vector3().fromArray(array,id*3).project(camera)
    return {x:v.x/2/height,y:(v.y/2-y)/height-.5,confidence:1}
  }
  const points=Array.from({length:33},()=>({confidence:0}))
  for(const [k,name] of [[11,'upperarm'],[13,'lowerarm'],[15,'hand'],[23,'thigh'],[25,'calf'],[27,'foot']]){
    for(const [i,side] of ['_l','_r'].entries())points[k+i]=pixel(m.joints,body.jointNames.indexOf(name+side))
  }
  const n=864,mask=new Uint8Array(n*n)
  const xy=Array.from({length:m.positions.length/3},(_,i)=>{
    const {x,y}=pixel(m.positions,i)
    return [(x+.5)*n-.5,(y+.5)*n-.5]
  })
  const t=body.triangles
  for(let i=0;i<t.length;i+=3){
    const [a,b]=xy[t[i]],[c,d]=xy[t[i+1]],[e,f]=xy[t[i+2]]
    const det=(d-f)*(a-e)+(e-c)*(b-f)
    if(!det)continue
    for(let j=Math.ceil(Math.min(b,d,f));j<=Math.max(b,d,f);j++){
      for(let k=Math.ceil(Math.min(a,c,e));k<=Math.max(a,c,e);k++){
        const u=((d-f)*(k-e)+(e-c)*(j-f))/det
        const v=((f-b)*(k-e)+(a-e)*(j-f))/det
        if(u>=0&&v>=0&&u+v<=1)mask[j*n+k]=1
      }
    }
  }
  const inside=(x,y)=>Math.max(Math.abs(x),Math.abs(y))>=.5?null:!!mask[Math.floor((y+.5)*n)*n+Math.floor((x+.5)*n)]
  const item=()=>({height,x:0,y,camera:manual?lens:undefined})
  return createView(ctx,{angle,item},{points,ratio:1,inside},false,scope)
}
const fit=(s,views,modes)=>fitBody(ctx,s,views,modes,()=>{})
test('camera-only change on a known model does not induce changes to pose or dimensions',async()=>{
  const lens={...cameraDefaults,ortho:false,focal:32,frame:height,pivot:.875}
  const views=[observation(model(initial),'Front'),observation(model(initial),'Side',lens)]
  const {state}=await fit(initial,views,['pose','body'])
  assert.equal(views[0].camera,undefined)
  assert.equal(views[1].camera?.focal,lens.focal)
  assert.deepEqual(state.angles,{})
  assert.deepEqual(state.targets,{})
})
test('recovers a real arm movement from two calibrated views without modifying body dimensions',async()=>{
  const goal={...initial,angles:{upperarm_l:[0,26,0]}}
  const target=model(goal)
  const lens={...cameraDefaults,ortho:false,frame:height,pivot:.875,focal:58}
  const views=['Front','Side'].map(a=>observation(target,a,lens,true))
  const j=3*body.jointNames.indexOf('hand_l'),hand=m=>new Vector3().fromArray(m.joints,j)
  const wrist=hand(target),start=wrist.distanceTo(hand(model(initial)))
  const {state}=await fit(initial,views,['pose'])
  const end=wrist.distanceTo(hand(model(state)))
  assert(views.every(v=>!v.camera))
  assert(start>.18&&end<.02)
  assert.deepEqual(state.targets,{})
})
test('recovers a real change of waist with stance and preset held constant',async()=>{
  const start=model(initial).creatorValues[4]
  const target=model({...initial,targets:{4:start+10}})
  const goal=target.creatorValues[4]
  const views=['Front','Side','Back'].map(a=>observation(target,a,cameraDefaults,true))
  const {state}=await fit(initial,views,['body'])
  const end=model(state).creatorValues[4]
  assert(goal-start>9&&Math.abs(end-goal)<2)
  assert.deepEqual(state.angles,{})
})
test('level planted feet constrain rotation and floor contact, explicit steps remain free',()=>{
  const feet=supportFeet(body,model(initial),[])
  assert(feet.planted)
  assert(feet.valid(model(initial)))
  assert(!feet.valid(model({...initial,angles:{calf_l:[0,0,8]}})))
  assert(!supportFeet(body,model(initial),[{angle:'Front',marks:[{key:27,photo:{y:-.4}},{key:28,photo:{y:-.2}}]}]).planted)
})
test('reject a fit that sacrifices one view or has no net gain',()=>{
  assert(!improvesOutline([.88,.82],[.82,.91]))
  assert(!improvesOutline([.9,.8],[.9,.8]))
  assert(improvesOutline([.86,.81],[.87,.83]))
})

test('glute fit recovers opposite side profiles on a separate body and preserves asymmetry',async t=>{
  const base={...initial,detail:{glutes:{left:{spread:20,projection:1},right:{spread:12,projection:2},physics:false}}}
  const original=structuredClone(base)
  for(const delta of [{roundness:78,upper:-24,lower:-9,projection:3},{roundness:-55,upper:16,lower:10,projection:-3}]){
    const goal=structuredClone(base)
    for(const side of ['left','right']){
      const edit=goal.detail.glutes[side]
      for(const [id,value] of Object.entries(delta))edit[id]=(edit[id]??0)+value
    }
    const target=model(goal)
    const views=['Front','Side','Back'].map(a=>observation(target,a,cameraDefaults,true,'glutes'))
    const {state,results}=await fit(base,views,['glutes'])
    const r=results.find(r=>r.mode==='glutes')
    t.diagnostic('Mean side error in mm '+r.gapBefore.toFixed(2)+' → '+r.gapAfter.toFixed(2))
    assert.ok(r&&r.gapAfter<r.gapBefore*.4&&r.gapAfter<1.3)
    const {left,right,physics}=state.detail.glutes
    assert.equal(physics,false)
    assert.equal(left.spread,20)
    assert.equal(right.spread,12)
    assert.equal((right.projection??0)-(left.projection??0),1)
    assert.equal(Math.sign(left.roundness),Math.sign(delta.roundness))
    assert.equal(left.roundness,right.roundness)
    assert.deepEqual({...state,detail:base.detail},base)
    assert.deepEqual(base,original)
    const repeated=await fit(state,views,['glutes'])
    assert.deepEqual(repeated.state,state)
  }
})
test('glute fit leaves an exact match or missing profile alone',async()=>{
  const views=['Back','Side'].map(a=>observation(model(initial),a,cameraDefaults,true))
  for(const input of [views,views.slice(0,1)]){
    const fitResult=await fit(initial,input,['glutes'])
    assert.deepEqual(fitResult.state,initial)
    assert.deepEqual(fitResult.results,[])
  }
})

test('Body only runs the local pass in a perspective side camera and guards the rear silhouette',async()=>{
  const lens={...cameraDefaults,ortho:false,focal:100,frame:height,pivot:.89,pitch:6}
  const edit={roundness:90,projection:5,upper:-26,lower:-14}
  const target=model({...initial,detail:{glutes:{left:edit,right:edit}}})
  const views=['Side','Back'].map(a=>observation(target,a,lens,true,'body'))
  const {state,results}=await fit(initial,views,['body'])
  const r=results.find(r=>r.mode==='glutes')
  assert.ok(r&&r.gapAfter<r.gapBefore*.5)
  assert.ok(state.detail.glutes.left.roundness>0)
  assert.deepEqual(state.angles,initial.angles)
  // Veto the same solution if a second view reports a loss.
  const modelHip=model(initial).values[7]
  const back={...views[1],score:m=>m.values[7]>modelHip+.1 ? .8 : .9}
  assert.deepEqual((await fit(initial,[views[0],back],['glutes'])).state,initial)
})

test('fits opposing waist and thigh depth on a posed synthetic body, protecting front and back',async()=>{
  const base={...initial,custom:true}
  const goal={...base,detail:{survey:{waistDepth:16,thighDepth:-12,seatBlend:5}}}
  const target=model(goal)
  const views=['Front','Side','Back'].map(a=>observation(target,a,cameraDefaults,true))
  const result=await fit(base,views,['body'])
  const profile=result.results.find(r=>r.mode==='profile')
  assert.ok(profile&&profile.gapAfter<profile.gapBefore*.65)
  assert.ok(profile.after.every((v,i)=>v>=result.results[0].before[i]-.002))
  assert.ok(result.state.detail.survey.waistDepth>6)
  assert.ok(result.state.detail.survey.thighDepth< -4)
  assert.deepEqual(base.detail,{})
  assert.deepEqual(result.state.angles,{})
})
