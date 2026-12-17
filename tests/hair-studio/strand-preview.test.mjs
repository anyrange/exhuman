import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import {N,settings,validateGroom} from '../../src/hair-studio/curves.js'
import {motionSettings} from '../../src/motion/preview-rest-settings.js'
import {adaptiveStrands,canReduce} from '../../src/hair-studio/strand-preview.js'
import {fractions} from '../../src/hair-studio/strand-spans.js'
import {initialSpans,previewOrder,strandTransition} from '../../src/hair-studio/strand-preview-order.js'
import {groups,firstFiber,spatialBend,movingBudget,portraitBudget} from '../../src/hair-studio/strand-budget.js'
import {projectStrands,reduceStrands} from '../../src/hair-studio/strand-reduction.js'
import {viewAxes,visibility} from '../../src/hair-studio/strand-visibility.js'
import {strands} from '../../src/hair-studio/render.js'

// Synthetic fibers with a bend, uneven trim times and two samples per knot.
function fixture(count=8){
  const path=new Float32Array(count*N*4),info=new Float32Array(count*4)
  const choices=new Uint16Array(count*N),shape=new Float32Array(count*N*2)
  const roots=new Float32Array(count*2).fill(.016)
  for(let i=0;i<count;i++){
    roots[count+i]=1
    info.set([i,.95,0,.004*(N-1)],4*i)
    for(let j=0;j<N;j++){
      const p=i*N+j
      path.set([.001*Math.cos(j*.4)+i*.002,1.55-.004*j,.04,j*.004],4*p)
      shape.set([.75*j,1],2*p)
      if(j<N-1)choices[p]=1|(1<<6)
    }
  }
  return {path,info,shape,roots,choices,spans:count*2*(N-1),
    finish:{tipFullness:.5,rootFade:0,rootFeather:.015,radius:.00009}}
}

test('adaptive display is reversible, validated and independent of the motion cache',()=>{
  const base=settings('bob')
  assert.equal(adaptiveStrands(base),false)
  assert.equal(adaptiveStrands({strandOnly:true}),true)
  assert.equal(adaptiveStrands({strandOnly:true,adaptiveStrands:false}),false)
  assert.equal(canReduce({subdivisions:{spans:movingBudget}}),false)
  for(const value of [false,true]){
    const edit={...base,adaptiveStrands:value}
    validateGroom(edit,false)
    assert.deepEqual(motionSettings(edit),motionSettings(base))
  }
  assert.throws(()=>validateGroom({...base,adaptiveStrands:'true'},false))
})

test('the initial draw covers every imported fiber from root to tip within 500k triangles',()=>{
  const count=20000,ids=new Uint16Array(count),out=new Float32Array(count*N*3)
  const plan=initialSpans({out,ids})
  assert.equal(plan.words.length,480000)
  assert.equal(plan.ranges.at(-1),plan.words.length/2)
  const lengths=new Uint16Array(count)
  for(let g=0;g<groups;g++)for(let j=plan.ranges[g];j<plan.ranges[g+1];j++){
    const code=plan.words[j*2],p=(code&(spatialBend-1))>>>10,fiber=Math.floor(p/N)
    assert.equal(code&spatialBend,spatialBend)
    assert.equal(fiber%groups,firstFiber(g))
    assert.equal((p%N)*fractions,lengths[fiber])
    lengths[fiber]+=code&63
  }
  assert.ok(lengths.every(v=>v===(N-1)*fractions))
})

test('the worker uses the displaced silhouette before testing body occlusion',()=>{
  const input=fixture(),front=viewAxes([0,0,1])
  const body={positions:Float32Array.of(-.2,1.35,.07,.2,1.35,.07,0,1.75,.07),index:Uint16Array.of(0,1,2)}
  const hidden=projectStrands(input,front)
  assert.ok(visibility(hidden,body,front).every(v=>v===0))
  input.skin={project(p){p[2]=.09}}
  const exposed=projectStrands(input,front)
  assert.equal(exposed.z[0],hidden.z[0],'root remains attached')
  assert.ok(visibility(exposed,body,front).some(v=>v>0))
  for(const direction of [[0,1,0],[0,-1,0],[.6,0,.8]]){
    const a=viewAxes(direction)
    for(let i=0;i<9;i+=3)assert.ok(Math.abs(Math.hypot(...a.slice(i,i+3))-1)<1e-10)
  }
})

test('merged spans fit the budget without crossing a tip or overflowing the packed stride',()=>{
  const input=fixture(),samples=projectStrands(input,viewAxes([0,0,1]))
  const weights=new Float32Array(samples.x.length).fill(1)
  for(const spatial of [false,true]){
    const plan=reduceStrands(samples,weights,123,{spatial})
    assert.equal(plan.words.length,246)
    assert.equal(plan.ranges.at(-1),123)
    assert.ok(plan.centers.every(Number.isFinite))
    const lengths=new Uint16Array(input.info.length/4)
    for(let i=0;i<plan.words.length;i+=2){
      const code=plan.words[i],p=(code&(spatialBend-1))>>>10,fiber=Math.floor(p/N)
      const phase=(code>>>6)&15,steps=code&63
      assert.equal(!!(code&spatialBend),spatial)
      assert.ok(phase<fractions&&steps>=1&&steps<=63)
      assert.equal(lengths[fiber],(p%N)*fractions+phase)
      lengths[fiber]+=steps
    }
    assert.ok(lengths.every(v=>v===(N-1)*fractions))
  }
  assert.equal(reduceStrands(samples,weights,3),null)
  assert.throws(()=>projectStrands({...input,spans:input.spans+1},samples.axes),/subdivision count/)
})

test('interrupted transitions keep complete groups and never exceed the larger budget',()=>{
  function plan(total,offset){
    const ranges=new Uint32Array(groups+1)
    for(let i=0;i<total;i++)ranges[1+((offset+i%97)%groups)]++
    for(let j=1;j<=groups;j++)ranges[j]+=ranges[j-1]
    return {ranges}
  }
  const a=plan(portraitBudget,220),b=plan(movingBudget,8),c=plan(movingBudget,126)
  const state=strandTransition()
  const size=()=>state.active.reduce((sum,v,i)=>sum+v.ranges[i+1]-v.ranges[i],0)
  state.advance(a,0,0)
  assert.equal(size(),portraitBudget)
  for(let t=1;t<=440;t++){
    const dest=t<=73?b:t<=138?a:t<=184?b:c
    state.advance(dest,t,255)
    assert.ok(size()<=movingBudget)
    assert.ok(state.active.every(v=>v===a||v===b||v===c))
  }
  assert.equal(state.pending,false)
  assert.equal(size(),movingBudget)
  assert.ok(state.active.every(v=>v===c))
})

test('cross-knot sorting uses fractional guide times and dense or compact offsets identically',()=>{
  const ids=Uint16Array.of(0,1),times=Float32Array.from({length:2*N},(_,p)=>(p%N)*.5)
  const order=previewOrder({ids,times},2*N)
  try{
    const a=18,b=spatialBend|(N<<10)|18
    const plan={words:Uint32Array.of(a,101,b,202),centers:Float32Array.of(0,0,0,0,0,.001),ranges:new Uint32Array(groups+1).fill(2,1)}
    order.transition.advance(plan,0,0)
    const dir=new T.Vector3(0,0,1)
    function sorted(...args){
      assert.equal(order.sort(dir,...args),2)
      return Array.from(order.texture.image.data.slice(0,4))
    }
    assert.deepEqual(sorted(null),[a,101,b,202])
    const delta=new Float32Array(8*N)
    delta[4+2]=.01
    assert.deepEqual(sorted(delta),[b,202,a,101])
    const dense=new Uint8Array(8*N).fill(128),compact=new Uint8Array(4).fill(128)
    const slots=new Uint32Array(2*N)
    dense[4*2+2]=compact[2]=148
    slots[2]=1
    assert.deepEqual(sorted(null,dense),[b,202,a,101])
    assert.deepEqual(sorted(null,compact,slots),sorted(null,dense))
    assert.deepEqual(sorted(null),[a,101,b,202])
  }finally{order.dispose()}
})

test('the viewport starts small, stills borrow full order and leaving Strands releases the worker',async t=>{
  const count=4000,groom={...settings('custom'),strandOnly:true,pending:false,strandDetail:true,density:count}
  const look={groom,hairColor:'#665544'}
  const ids=new Uint16Array(count),out=new Float32Array(count*N*3)
  for(let p=0;p<count*N;p++){
    const j=p%N
    out.set([Math.sin(j*2)*.015,1.72-.008*j,.08+.00001*Math.floor(p/N)],p*3)
  }
  const fibers={ids,out,shade:new Float32Array(count).fill(.9)}
  const styled={out:out.slice(0,N*3),holds:Float32Array.of(1)}
  const field={data:new Uint8Array(1),w:1,h:1}
  const stage={body:()=>({positions:new Float32Array(),index:new Uint16Array(),inverse:new T.Matrix4().toArray()}),render:()=>{}}
  const workers=[]
  const old=globalThis.Worker
  globalThis.Worker=class{
    constructor(){workers.push(this)}
    postMessage(message){this.message=structuredClone(message)}
    terminate(){this.closed=true}
  }
  t.after(()=>{if(old)globalThis.Worker=old;else delete globalThis.Worker})
  const view=strands({wispStart:10},styled,groom,field,fibers,field,stage)
  const {mesh,motion}=view,renderer={getCurrentViewport:v=>v.set(0,0,600,900)}
  const camera=new T.PerspectiveCamera()
  const draw=live=>{
    camera.userData.studioViewport=live
    mesh.onBeforeRender(renderer,null,camera)
    const size=mesh.geometry.instanceCount
    mesh.onAfterRender()
    return size
  }
  const atlas=()=>mesh.material.uniforms.orderedSpans.value
  try{
    view.update(look)
    assert.equal(view.canReduce,true)
    assert.equal(atlas(),null)
    const initial=draw(true),small=atlas()
    assert.equal(initial,count*12)
    assert.equal(view.reduced,true)
    assert.ok(draw(false)>movingBudget)
    assert.equal(mesh.geometry.instanceCount,initial)
    assert.equal(atlas(),small)
    assert.throws(()=>view.withPortraitOrder(camera,motion.image.data,()=>{
      assert.notEqual(atlas(),small)
      assert.ok(mesh.geometry.instanceCount>movingBudget)
      throw Error('failed photo')
    }),/failed photo/)
    assert.equal(atlas(),small)
    assert.equal(draw(true),initial)
    await new Promise(resolve=>setTimeout(resolve,0))
    assert.equal(workers.length,1)
    const worker=workers[0]
    assert.notEqual(worker.message.source.path,mesh.material.uniforms.fiberPath.value.image.data)
    look.hairColor='#abadca'
    view.update(look)
    draw(true)
    assert.equal(worker.closed,undefined)
    view.suspend()
    assert.equal(worker.closed,true)
    assert.equal(atlas(),null)
    view.resume()
    assert.equal(draw(true),initial)
    groom.adaptiveStrands=false
    view.update(look)
    assert.ok(draw(true)>movingBudget)
    assert.equal(view.reduced,false)
    await new Promise(resolve=>setTimeout(resolve,0))
    assert.equal(workers.length,1,'disabling the preview canceled its queued worker')
  }finally{view.dispose()}
})

test('static orbit streams indices with exactly the direct depth order, including ties',()=>{
  const ids=new Uint16Array(329),out=new Float32Array(ids.length*N*3)
  for(let i=0;i<out.length;i++)out[i]=.01*Math.sin(i%43)
  const fibers={ids,out,inner:ids.map((_,i)=>i%2)}
  const plan=initialSpans(fibers)
  const direct=previewOrder(fibers,N),view=previewOrder(fibers,N)
  try{
    for(const o of [direct,view])o.transition.advance(plan,0,0)
    for(const x of [0,1,-1]){
      const dir=new T.Vector3(x,0,1).normalize()
      const size=view.sortView(dir)
      assert.equal(size,direct.sort(dir))
      assert.equal(view.texture.version,1)
      const addresses=view.indices.image.data
      assert.ok(addresses.byteLength<view.texture.image.data.byteLength)
      const actual=new Uint32Array(size*2)
      for(let i=0;i<size;i++){
        const k=2*addresses[i]
        actual[2*i]=view.texture.image.data[k]
        actual[2*i+1]=view.texture.image.data[k+1]
      }
      assert.deepEqual(actual,direct.texture.image.data.subarray(0,size*2))
    }
    const axis=new T.Vector3(0,0,-1)
    view.sort(axis)
    assert.equal(view.indices,null)
    view.sortView(axis)
    assert.deepEqual(view.texture.image.data.subarray(0,plan.words.length),plan.words)
  }finally{view.dispose();direct.dispose()}
})
