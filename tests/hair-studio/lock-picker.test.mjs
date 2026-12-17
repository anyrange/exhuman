import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import {N,stride,settings,validateGroom} from '../../src/hair-studio/curves.js'
import {brush,cutSweep} from '../../src/hair-studio/brush.js'
import {projectLocks,pickLocks,lockSweep,hairLayer} from '../../src/hair-studio/lock-picker.js'
import {crossings,scissors} from '../../src/hair-studio/scissors.js'
import {commitTrim,trimFibers} from '../../src/hair-studio/trim.js'

function testView(...locks){
  const points=new Float32Array(locks.length*stride),ids=new Uint16Array(locks.length)
  const zones=[]
  for(let i=0;i<locks.length;i++){
    const [x,z,id=i,zone=1]=locks[i]
    ids[i]=id;zones[id]=zone
    for(let j=0;j<N;j++)points.set([x,j*10,z],i*stride+j*3)
  }
  return {points,w:200,h:240,depth:()=>Infinity,fibers:{ids,out:points},base:{},zones}
}
const ids=hits=>hits.map(h=>h.id)
test('the closest visible follower supplies one weighted hit per guide between knots',()=>{
  const p=testView([27,1,18],[32,1,18],[35,1,27],[50,1,35])
  const hits=pickLocks(p,{x:32,y:77},{size:6,strength:76})
  assert.deepEqual(ids(hits),[18,27])
  const a=hits[0]
  assert.equal(a.fiber,1)
  assert.equal(a.station,7.7)
  assert.equal(a.segment,7)
  assert.equal(a.weight,.76)
  assert.ok(hits[1].weight>0&&hits[1].weight<a.weight)
  assert.equal(hits[1].distance,3)
  assert.deepEqual(ids(pickLocks(p,{x:32,y:77},{size:6,singleGuide:true})),[18])
  assert.deepEqual(pickLocks(p,{x:32,y:77},{strength:0}),[])
})
test('the front layer is local, including hidden guides outside the section or selected group',()=>{
  const p=testView([40,1],[40,1.04,1,2],[65,1.15,2,2],[90,1.15])
  p.depth=x=>x===90?1:Infinity
  const pick=ui=>ids(pickLocks(p,{x:40,y:75},{size:70,...ui}))
  assert.deepEqual(pick(),[0,2])
  assert.deepEqual(pick({zone:2}),[2])
  assert.deepEqual(pick({guideFilter:new Set([1])}),[])
  assert.deepEqual(pick({guideFilter:new Set()}),[])
  assert.deepEqual(pick({brushDepth:Infinity}),[])
  assert.deepEqual(pick({zone:2,brushDepth:50}),[1,2])
  assert.deepEqual(pick({guideFilter:new Set([1]),brushDepth:50}),[1])
  assert.deepEqual(pick({guideFilter:new Set([1]),zone:1,brushDepth:50}),[])
})
test('brush can reach a visible portion of a partially covered segment',()=>{
  const p=testView([42,1])
  p.depth=(x,y)=>y<58?.9:Infinity
  const [hit]=pickLocks(p,{x:42,y:55},{size:4})
  assert.equal(hit.y,58)
  assert.equal(hit.station,5.8)
  assert.deepEqual(pickLocks(p,{x:42,y:55},{size:2}),[])
  p.depth=(x,y)=>y>52&&y<59?.9:Infinity
  assert.equal(pickLocks(p,{x:42,y:55},{size:4})[0].y,52)
  p.depth=(x,y)=>y>51&&y<58?.9:Infinity
  assert.equal(pickLocks(p,{x:42,y:55},{size:4})[0].y,58)
})
test('a sparse walk over tile boundaries agrees with full visible hair depth',()=>{
  const p=testView([64,1],[64,1.03],[141,1],[170,1.02])
  for(let j=0;j<N;j++){
    p.points[j*3]=Math.cos(j*.7)*30+64
    p.points[j*3+stride]=p.points[j*3]
  }
  const full={...p,front:hairLayer(p)},lazy={...p,front:hairLayer(p,true)}
  for(const [x,y] of [[64,127],[141,32],[63,65],[168,142],[64,64],[64,125]]){
    assert.deepEqual(pickLocks(lazy,{x,y},{size:36}),pickLocks(full,{x,y},{size:36}))
  }
})
test('perspective interpolation reads fractional, original stations after a trim',()=>{
  const p=testView([35,1])
  const groom=settings()
  commitTrim(groom,[[0,1.5]])
  trimFibers(p.base,p.fibers,groom)
  const high=p.fibers.times[1]
  const before=p.points.slice()
  p.perspective=true
  p.points[5]=2
  const [hit]=pickLocks(p,{x:35,y:p.points[4]/2},{size:.1})
  assert.equal(hit.fraction,1/3)
  assert.equal(hit.screenFraction,.5)
  assert.ok(Math.abs(hit.station-high/3)<1e-7)
  p.points[5]=1
  assert.deepEqual(p.points,before)
  assert.deepEqual(pickLocks(p,{x:35,y:72},{size:6}),[])
})
test('a fast paint stroke catches each crossing once, with maximum weight and no dabs in empty space',()=>{
  const p=testView([24,1],[58,1],[100,1],[104,1])
  const start={x:0,y:48},end={x:114,y:53}
  const sweep=lockSweep(p,start,{size:3,strength:80})
  assert.equal(sweep(start).size,0)
  const hits=sweep(end)
  assert.equal(hits.size,4)
  for(const h of hits.values())assert.equal(h.weight,.8)
  assert.equal(sweep(end),hits)
  assert.equal(sweep(start),hits)
  assert.equal(hits.size,4)
  const one=lockSweep(p,{x:25,y:43},{size:4,singleGuide:true})
  one({x:25,y:43})
  assert.deepEqual([...one(end).keys()],[0])
})
test('both blades respect section membership without revealing hair behind the group',()=>{
  const p=testView([20,1],[20,1.04],[45,1],[65,1])
  const group=new Set([1,2])
  const a={x:0,y:65},b={x:80,y:65}
  for(const hit of [(reach,g)=>crossings(p,a,b,0,reach,g),(reach,g)=>cutSweep(p,a,3,0,reach,g)(b)]){
    assert.deepEqual([...hit(.012,group).keys()],[2])
    assert.deepEqual([...hit(.08,group).keys()],[1,2])
    assert.deepEqual([...hit(.08,new Set()).keys()],[])
  }
})
test('group IDs belong to guides while imported trim keys belong to source fibers',()=>{
  const p=testView([20,1,301],[40,1,15],[60,1,301])
  p.base={fibers:true,links:new Uint16Array(9)}
  const group=new Set([301]),a={x:0,y:65},b={x:80,y:65}
  const cut=cutSweep(p,a,3,0,.012,group)
  assert.deepEqual([...cut(b).keys()],[0,6])
  assert.deepEqual([...crossings(p,a,b,0,.012,group).keys()],[0,6])
  assert.deepEqual(ids(pickLocks(p,b,{size:3,guideFilter:group},a)),[301])
})

// Synthetic camera and depth readback. No external hair, body or GPU fixture.
function stageMock(){
  const w=200,h=240,root=new T.Group(),camera=new T.OrthographicCamera(-.1,.1,.12,-.12,.01,3)
  camera.position.z=1
  camera.updateMatrixWorld()
  const scene=new T.Scene()
  scene.add(root)
  const renderer={getRenderTarget(){},setRenderTarget(){},clear(){},render(){},
    readRenderTargetPixels(_target,_x,_y,_w,_h,bytes){bytes.fill(255)}}
  const stage={renderer,camera,scene,render(){},orbit:{enabled:true}}
  const {fibers,zones}=testView([40,1],[65,1])
  for(let k=0;k<fibers.out.length;k+=3){
    fibers.out[k]=(fibers.out[k]-w/2)*.001
    fibers.out[k+1]=(h/2-fibers.out[k+1])*.001
    fibers.out[k+2]=0
  }
  const out=fibers.out.slice(),prev=new Float32Array(6)
  prev.set(out.slice(0,3));prev.set(out.slice(stride,stride+3),3)
  const view={fibers,mesh:{visible:true},guides:{visible:false},motion:{image:{data:new Float32Array(2*N*4)}}}
  const fixed={project(){}}
  const studio={root,view,styled:{out,zones},base:{src:out,prev},contact:fixed,scalp:fixed,
    stop(){view.motion.image.data.fill(0)},brush(){}}
  stage.figure={studio}
  return {stage,studio,w,h}
}
test('projection uses guides only when shown and restores visibility if readback fails',()=>{
  const {stage,studio,w,h}=stageMock()
  studio.styled.out[0]=.065
  const prev=studio.view.fibers.out.slice()
  assert.equal(projectLocks(stage,studio,w,h).points[0],40)
  studio.view.guides.visible=true
  assert.equal(projectLocks(stage,studio,w,h).points[0],165)
  assert.deepEqual(studio.view.fibers.out,prev)
  stage.renderer.render=()=>{assert.equal(studio.root.visible,false);throw Error('readback failed')}
  assert.throws(()=>projectLocks(stage,studio,w,h),/readback failed/)
  assert.equal(studio.root.visible,true)
})
test('body depth hides far-side hair in perspective and orthographic cameras',()=>{
  const {stage,studio,w,h}=stageMock()
  for(const camera of [stage.camera,new T.PerspectiveCamera(30,w/h,.01,3)]){
    stage.camera=camera
    camera.position.z=1
    camera.updateMatrixWorld()
    for(const meters of [.9,1.1]){
      const z=new T.Vector3(0,0,-meters).applyMatrix4(camera.projectionMatrix).z
      const depth=Math.floor((1+z)*.5*2**32)
      const packed=[depth>>>24,depth>>>16&255,depth>>>8&255,depth&255]
      stage.renderer.readRenderTargetPixels=(_target,_x,_y,_w,_h,pixels)=>{
        for(let i=0;i<pixels.length;i+=4)pixels.set(packed,i)
      }
      const p=projectLocks(stage,studio,w,h)
      assert.ok(Math.abs(p.depth(33,42)-meters)<1e-6)
      const at={x:p.points[3],y:p.points[4]}
      assert.deepEqual(ids(pickLocks(p,at,{size:3,brushDepth:80})),meters<1?[]:[0])
    }
  }
})

function gesture(t,ui,select){
  const {stage,studio,w,h}=stageMock()
  const canvas=Object.assign(new EventTarget(),{
    classList:{add(){},remove(){}},
    getBoundingClientRect:()=>({width:w,height:h,left:0,top:0}),
    setPointerCapture(id){this.pointer=id},hasPointerCapture(id){return this.pointer===id},
    releasePointerCapture(){this.pointer=null}
  })
  stage.renderer.domElement=canvas
  const win=new EventTarget(),draw=new Proxy({},{get:()=>()=>{}})
  globalThis.window=win
  globalThis.document={createElement:()=>({style:{},remove(){},getContext:()=>draw}),body:{append(){}}}
  globalThis.devicePixelRatio=1
  const groom=settings('waves'),commits=[]
  const ctx={s:{look:{groom}},stage,notify(){},error(e){throw e},edit(fn,phase){fn(this.s);commits.push(phase)}}
  const options={size:3,strength:100,cutSize:3,cutDepth:12,...ui}
  const dispose=ui.tool==='Scissors'?scissors(ctx,options):brush(ctx,options,select)
  const fire=(name,x=40,opts={})=>{
    const event=Object.assign(new Event(name),{button:0,pointerId:7,clientX:x,clientY:72,...opts})
    const target=name.includes('pointer')?canvas:win
    target.dispatchEvent(event)
  }
  t.after(()=>{
    dispose()
    delete globalThis.window;delete globalThis.document;delete globalThis.devicePixelRatio
  })
  return {fire,groom,commits,canvas,stage,studio,options}
}
test('paint across locks is one commit and Escape, Alt and lost capture leave no edit',t=>{
  const {fire,groom,commits,stage}=gesture(t,{tool:'Tint'})
  for(const [event,opts] of [['keydown',{key:'Escape'}],['pointermove',{altKey:true}],['pointercancel'],['lostpointercapture'],['blur']]){
    fire('pointerdown')
    assert.equal(stage.orbit.enabled,false)
    fire('pointermove',65)
    fire(event,40,opts)
    fire('pointerup',66)
    assert.equal(stage.orbit.enabled,true)
    assert.equal(commits.length,0)
  }
  fire('pointerdown',10)
  fire('pointermove',43)
  assert.equal(groom.edits.length,0)
  fire('pointerup',83)
  assert.deepEqual(commits,['commit'])
  assert.equal(groom.edits.length,1)
  assert.deepEqual(groom.edits[0].hits,[[0,1],[1,1]])
  fire('pointerdown')
  fire('pointerup')
  assert.equal(commits.length,1)
  validateGroom(groom,false)
})
test('roots blend once per gesture even with repeated movement over a guide',t=>{
  const {fire,groom,commits}=gesture(t,{tool:'Roots',rootShift:24,strength:50,guideFilter:new Set([1])})
  fire('pointerdown')
  fire('pointermove',65)
  fire('pointermove',40)
  fire('pointerup',65)
  assert.deepEqual(commits,['commit'])
  assert.equal(groom.rootOffsets[0],0)
  assert.equal(groom.rootOffsets[1],12)
  validateGroom(groom,false)
})
test('Untint ignores unpainted locks and clears painted locks with one sweep',t=>{
  const {fire,groom,commits}=gesture(t,{tool:'Untint'})
  fire('pointerdown')
  fire('pointerup',70)
  assert.equal(commits.length,0)
  groom.edits.push({op:'Tint',hits:[[0,1],[1,.5]],t:0,delta:[0,0,0]})
  fire('pointerdown')
  fire('pointerup',70)
  assert.deepEqual(groom.edits[1].hits,[[0,1],[1,1]])
  fire('pointerdown')
  fire('pointerup',70)
  assert.equal(commits.length,1)
})
test('a new filter or playback during a gesture prevents stale paint',t=>{
  const {fire,stage,commits,options}=gesture(t,{tool:'Tint'})
  fire('pointerdown')
  options.guideFilter=new Set([1])
  fire('pointerup',65)
  fire('pointerdown',65)
  stage.model={preview:true}
  fire('pointerup',65)
  assert.deepEqual(commits,[])
  assert.equal(stage.orbit.enabled,true)
})
for(const tool of ['Cut','Scissors'])test(tool+' commits only the active group and cancels a changed group',t=>{
  const {fire,groom,commits,options}=gesture(t,{tool,guideFilter:new Set([0])})
  fire('pointerdown',25)
  fire('pointermove',50)
  options.guideFilter=new Set([1])
  fire('pointerup',80)
  assert.equal(commits.length,0)
  fire('pointerdown',25)
  fire('pointerup',80)
  assert.equal(commits.length,1)
  assert.equal(groom.edits[0].cuts.length,2)
  assert.equal(groom.edits[0].cuts[0],1)
  validateGroom(groom,false)
})
test('select can widen an existing filter and never modifies the groom',t=>{
  let selected
  const {fire,commits}=gesture(t,{tool:'Select',guideFilter:new Set([0])},ids=>{selected=ids})
  fire('pointerdown')
  fire('pointerup',65)
  assert.deepEqual(selected,new Set([0,1]))
  assert.deepEqual(commits,[])
})
test('grab honors zero motion, cancelled previews and orthographic drag scale',t=>{
  const {fire,commits,groom,studio}=gesture(t,{tool:'Grab'})
  fire('pointerdown')
  fire('pointerup')
  assert.equal(commits.length,0)
  fire('pointerdown')
  fire('pointermove',65)
  assert.ok(studio.view.motion.image.data.some(Boolean))
  fire('pointercancel')
  assert.ok(!studio.view.motion.image.data.some(Boolean))
  assert.equal(commits.length,0)
  fire('pointerdown')
  fire('pointerup',65)
  assert.deepEqual(commits,['commit'])
  assert.equal(groom.edits[0].delta[0],.025)
  validateGroom(groom,false)
})
test('an already pinned guide does not add an undo step',t=>{
  const {fire,groom,commits}=gesture(t,{tool:'Pin'})
  groom.hold=0
  for(let i=0;i<2;i++){
    fire('pointerdown')
    fire('pointerup')
  }
  assert.deepEqual(commits,['commit'])
})
