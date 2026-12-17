import assert from 'node:assert/strict'
import {getEventListeners} from 'node:events'
import test from 'node:test'
import {Group} from 'three'
import {stride} from '../../src/hair-studio/curves.js'
import {lockInput,lockSession} from '../../src/hair-studio/locks/session.js'

function fit(cut='bob'){
  return {
    base:{cut,src:new Float32Array(3*stride)},
    current:{holds:Float32Array.of(.4,.6,.9),zones:Uint8Array.of(1,2,3)},
    fibers:{out:new Float32Array(4*stride),ids:Uint16Array.of(2,1,0,2),inner:Uint8Array.of(1,0,0,1)},
    contact:{},scalp:{}
  }
}

test('trimmed paths preserve imported lock labels, source sampling and stable child IDs',()=>{
  const {base,current,fibers}=fit('custom')
  Object.assign(base,{fibers:new Float32Array(8*stride),links:Uint16Array.of(2,1,1,0,0,1,2,1),
    renderLockId:Int32Array.of(-99,7,0,9,-99,20,1010101,4)})
  const data=lockInput(base,current,fibers)
  assert.deepEqual(data.keys,Uint32Array.of(0,2,4,6))
  assert.deepEqual(data.sourceLocks,Int32Array.of(-99,0,-99,1010101))
  for(const k of ['out','ids','inner'])assert.equal(data[k],fibers[k])
  for(const k of ['zones','holds'])assert.equal(data[k],current[k])
  const plain=lockInput({cut:'bob'},current,fibers)
  assert.equal(plain.sourceLocks,undefined)
  assert.deepEqual(plain.keys,Uint32Array.of(0,1,2,3))
  const cascade=fit('cascade')
  const keys=n=>lockInput(cascade.base,current,{ids:new Uint16Array(n)}).keys
  assert.deepEqual(keys(6),Uint32Array.of(0,3,1,4,2,5))
  assert.deepEqual(keys(9),Uint32Array.of(0,3,6,1,4,7,2,5,8))
})

// Workers can reply after abort. Deliberately let the old promise resolve or
// reject and emit progress at any time to test the viewport's own guards.
function viewport(t){
  const root=new Group(),jobs=[],views=[],seen=[]
  const hooks={}
  function prepare(input,options){
    const pending=Promise.withResolvers()
    jobs.push({...pending,...options,input})
    options.onProgress(0)
    return pending.promise
  }
  function render(result,fibers,scalp,contact){
    if(result.invalid)throw Error('Invalid geometry')
    const mesh=new Group()
    const view={mesh,fibers,scalp,contact,stats:{locks:7},disposals:0,
      dispose(){this.disposals++;mesh.removeFromParent()}}
    views.push(view)
    hooks.render?.()
    return view
  }
  const session=lockSession(root,()=>{
    seen.push(session.bake.key)
    hooks.ready?.()
  },prepare,render)
  t.after(()=>{
    session.dispose()
    assert.equal(root.children.length,0)
    for(const view of views)assert.equal(view.disposals,1)
  })
  return {session,jobs,root,seen,views,hooks}
}
const baked=key=>({key,cached:true,rig:{parentCount:4}})
const abort={name:'AbortError'}

test('manual and reentrant progress requests join one preparation and one viewport',async t=>{
  const {session,jobs,seen,views,root}=viewport(t)
  await assert.rejects(session.ensure(),/fit the hairstyle/)
  const input=fit()
  session.bind(input)
  const history=[]
  let joined
  session.watch(status=>{
    history.push(status.phase)
    if(status.phase==='building')joined=session.ensure()
  })
  const first=session.ensure()
  assert.equal(session.ensure(),first)
  await Promise.resolve()
  assert.equal(joined,first)
  assert.equal(jobs.length,1)
  assert.equal(jobs[0].input.out,input.fibers.out)
  jobs[0].onProgress(.53)
  assert.equal(session.status.progress,.53)
  const result=baked('a')
  jobs[0].resolve(result)
  assert.equal(await first,result)
  assert.equal(await session.ensure(),result)
  assert.equal(jobs.length,1)
  assert.deepEqual(history,['idle','building','building','ready'])
  assert.deepEqual(seen,['a'])
  assert.equal(session.view,views[0])
  for(const k of ['fibers','scalp','contact'])assert.equal(session.view[k],input[k])
  assert.equal(session.status.stats,views[0].stats)
  assert.equal(session.status.parents,4)
  assert.equal(session.status.cached,true)
  assert.deepEqual(root.children,[views[0].mesh])
})

test('scheduled builds debounce, honor rebind and dispose, and do not spin after failure',async t=>{
  const previous=Object.getOwnPropertyDescriptor(globalThis,'Worker')
  globalThis.Worker=class{}
  t.after(()=>{if(previous)Object.defineProperty(globalThis,'Worker',previous);else delete globalThis.Worker})
  t.mock.timers.enable({apis:['setTimeout']})
  const {session,jobs}=viewport(t)
  session.bind(fit())
  session.schedule()
  t.mock.timers.tick(110)
  session.bind(fit('silk'))
  session.schedule()
  session.schedule()
  t.mock.timers.tick(124)
  await Promise.resolve()
  assert.equal(jobs.length,0)
  t.mock.timers.tick(1)
  await Promise.resolve()
  assert.equal(jobs.length,1)
  assert.equal(jobs[0].input.cut,'silk')
  assert.equal(jobs[0].rebuild,false)
  const started=session.ensure()
  jobs[0].reject(Error('Worker failed'))
  await assert.rejects(started,/Worker failed/)
  assert.equal(session.status.phase,'error')
  session.schedule()
  t.mock.timers.tick(500)
  await Promise.resolve()
  assert.equal(jobs.length,1)
  const forced=session.ensure({rebuild:true})
  await Promise.resolve()
  assert.equal(jobs[1].rebuild,true)
  jobs[1].resolve(baked('fix'))
  await forced
  session.schedule()
  t.mock.timers.tick(500)
  session.bind(fit())
  session.schedule()
  session.dispose()
  t.mock.timers.tick(500)
  await Promise.resolve()
  assert.equal(jobs.length,2)
})

test('forced rebuild joins one replacement and rejects stale progress, success and failure',async t=>{
  const {session,jobs,seen,views}=viewport(t)
  session.bind(fit())
  const a=session.ensure()
  await Promise.resolve()
  const b=session.ensure({rebuild:true})
  assert.equal(session.ensure({rebuild:true}),b)
  assert.equal(session.ensure(),b)
  assert.equal(jobs[0].signal.aborted,true)
  await Promise.resolve()
  jobs[1].onProgress(.6)
  jobs[0].onProgress(1)
  assert.equal(session.status.progress,.6)
  jobs[0].resolve(baked('old'))
  await assert.rejects(a,abort)
  assert.equal(views.length,0)
  session.bind(fit('silk'))
  assert.equal(jobs[1].signal.aborted,true)
  const c=session.ensure()
  await Promise.resolve()
  jobs[1].reject(Error('late worker failure'))
  await assert.rejects(b,abort)
  assert.equal(session.status.phase,'building')
  jobs[2].resolve(baked('new'))
  await c
  jobs[1].onProgress(.8)
  assert.deepEqual(seen,['new'])
  assert.equal(session.status.phase,'ready')
  assert.equal(session.bake.key,'new')
})

test('failed replacement retains prior geometry through prepare, render and first-frame failures',async t=>{
  const {session,jobs,root,hooks}=viewport(t)
  session.bind(fit())
  const first=session.ensure()
  await Promise.resolve()
  jobs[0].resolve(baked('first'))
  const prior=await first,view=session.view
  for(const phase of ['worker','geometry','viewport']){
    const pending=session.ensure({rebuild:true})
    await Promise.resolve()
    assert.equal(session.view,view)
    assert.equal(view.mesh.visible,true)
    if(phase==='viewport')hooks.ready=()=>{throw Error('viewport failed')}
    if(phase==='worker')jobs.at(-1).reject(Error('worker failed'))
    else jobs.at(-1).resolve({...baked('bad'),invalid:phase==='geometry'})
    await assert.rejects(pending,new RegExp(phase))
    assert.equal(session.status.phase,'error')
    assert.equal(session.view,view)
    assert.equal(session.bake,prior)
    assert.equal(view.mesh.visible,true)
    assert.equal(view.disposals,0)
    assert.deepEqual(root.children,[view.mesh])
  }
  hooks.ready=null
  const success=session.ensure({rebuild:true})
  await Promise.resolve()
  jobs.at(-1).resolve(baked('next'))
  await success
  assert.equal(session.bake.key,'next')
  assert.equal(session.status.phase,'ready')
  assert.equal(view.disposals,1)
  assert.deepEqual(root.children,[session.view.mesh])
})

test('rebind inside the render or ready callback cannot resurrect a stale viewport',async t=>{
  for(const phase of ['render','ready']){
    const {session,jobs,root,hooks}=viewport(t)
    session.bind(fit())
    const first=session.ensure()
    await Promise.resolve()
    jobs[0].resolve(baked('old'))
    await first
    const next=session.ensure({rebuild:true})
    await Promise.resolve()
    hooks[phase]=()=>session.bind(fit('tail'))
    jobs[1].resolve(baked('changed'))
    await assert.rejects(next,abort)
    assert.equal(session.status.phase,'idle')
    assert.equal(session.view,null)
    assert.equal(session.bake,null)
    assert.equal(root.children.length,0)
  }
})

test('disposing during a build detaches subscriptions and ignores all later replies',async t=>{
  const {session,jobs,seen}=viewport(t)
  const first=new AbortController(),other=new AbortController(),events=[]
  session.watch(()=>assert.fail('already aborted'),AbortSignal.abort())
  session.watch(s=>events.push(s.phase),first.signal)
  first.abort()
  session.watch(s=>events.push(s.phase),other.signal)
  session.bind(fit())
  const pending=session.ensure()
  await Promise.resolve()
  assert.deepEqual(events,['idle','idle','idle','building'])
  assert.equal(getEventListeners(other.signal,'abort').length,1)
  session.dispose()
  assert.equal(getEventListeners(other.signal,'abort').length,0)
  assert.equal(jobs[0].signal.aborted,true)
  jobs[0].onProgress(1)
  jobs[0].resolve(baked('disposed'))
  await assert.rejects(pending,abort)
  await assert.rejects(session.ensure(),/fit the hairstyle/)
  assert.equal(events.length,4)
  assert.deepEqual(seen,[])
})
