import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import {N,stride,settings,validateGroom} from '../../src/hair-studio/curves.js'
import {brush,paintRoots} from '../../src/hair-studio/brush.js'
import {rootLine} from '../../src/hair-studio/root-line.js'
import {pigmentSampler,rootLength} from '../../src/hair-studio/root-pigment.js'
import {commitTrim,trimFibers} from '../../src/hair-studio/trim.js'

function scene(...locks){
  const points=new Float32Array(locks.length*stride),out=new Float32Array(points.length)
  const zones=[],ids=new Uint16Array(locks.length),shade=new Float32Array(locks.length)
  for(let i=0;i<locks.length;i++){
    const [x,id=i,z=1,zone=1,step=5,color=1]=locks[i]
    ids[i]=id;shade[i]=color;zones[id]=zone
    for(let j=0;j<N;j++){
      const k=i*stride+3*j
      points.set([x,j*10,z],k)
      out.set([0,1.7+j*.001*step,0],k)
    }
  }
  return {points,zones,w:200,h:240,fibers:{out,ids,shade},depth:()=>Infinity}
}
const cross=(p,y,ui={},groom={})=>rootLine(p,{x:0,y},ui,groom)({x:190,y})
const close=(a,b,epsilon=.001)=>assert.ok(Math.abs(a-b)<epsilon,a+' differs from '+b)

test('the transition is centered on the line after guide variation, follower shade and blending',()=>{
  const p=scene([24,0,1,1,5,.72],[60,17,1,1,5,1],[90,479,1,1,5,1.4])
  const g={...settings(),rootFeather:18,rootLength:26,rootColor:'#382f2b'}
  const hits=cross(p,111.5,{},g)
  assert.equal(hits.size,3)
  paintRoots(g,[...hits.keys()].map(id=>[id,1]),id=>hits.get(id).offset)
  for(const [id,hit] of hits){
    const factor=.77+.32*((id*.618034)%1)+.15*[0,.5,1][hit.fiber]
    close((hit.offset+26)*factor+9,55.75)
    close(rootLength(g,id)*1000*factor+9,55.75,.063)
    assert.equal(hit.segment,11)
    close(hit.screenFraction,.15)
  }
  // The CPU pigment sampler and the middle follower both use seed 0.5.
  const tint=new T.Color('#dfc495'),root=new T.Color(g.rootColor)
  const color=pigmentSampler(g,tint)(0,.42,.05575,17)
  for(const c of ['r','g','b'])close(Math.log(color[c]/root[c])/Math.log(tint[c]/root[c]),.5,.006)
  validateGroom(g,false)
})

test('perspective uses the trimmed rest arc, including uneven lengths and a corner',()=>{
  const p=scene([50]),g=settings()
  p.fibers.out.set([0,0,0,.03,0,.04,.03,.024,.04])
  commitTrim(g,[[0,1.5]])
  trimFibers({},p.fibers,g)
  p.perspective=true
  p.points[13*3+2]=2
  const before=p.fibers.out.slice()
  const hit=cross(p,125).get(0)
  const t=p.fibers.times,station=t[12]+(t[13]-t[12])/3
  close(hit.offset*.845+7,50+24*(station-1))
  assert.deepEqual(p.fibers.out,before)
})

test('surface depth includes unselected occluders and never reaches through the body',()=>{
  const p=scene([64,2],[64,3,1.04,2],[90,4,1.1,2],[110,5,1.2,2])
  p.depth=x=>x>100?1.1:Infinity
  const ids=ui=>[...cross(p,64,ui).keys()]
  assert.deepEqual(ids(),[2,4])
  assert.deepEqual(ids({zone:2}),[4])
  assert.deepEqual(ids({guideFilter:new Set([3,5])}),[])
  assert.deepEqual(ids({guideFilter:new Set()}),[])
  assert.deepEqual(ids({zone:2,brushDepth:50}),[3,4])
  assert.deepEqual(ids({zone:2,brushDepth:50,guideFilter:new Set([2,3])}),[3])
})

test('a strand parallel to the trace still occludes a crossing beneath it',()=>{
  const p=scene([64],[64,1,1.04])
  for(let j=0;j<N;j++)p.points.set([j*8,80,1],j*3)
  assert.equal(cross(p,80).size,0)
  assert.deepEqual([...cross(p,80,{brushDepth:50}).keys()],[1])
  assert.equal(cross(p,80,{brushDepth:Infinity}).size,0)
})

test('a curl that crosses twice contributes only the nearer branch in either order',()=>{
  const p=scene([30,7,1,1,30])
  p.points.set([30,0,1.03,30,100,1.03,35,100,1,35,0,1])
  for(let j=4;j<N;j++)p.points[j*3+1]=0
  assert.equal(cross(p,50,{brushDepth:80}).get(7).segment,2)
  p.points[2]=p.points[5]=.97
  assert.equal(cross(p,50,{brushDepth:80}).get(7).segment,0)
})

test('an inward scalp crossing is skipped while reachable lengths clamp to 0–120 mm',()=>{
  const p=scene([40,0,1,1,-5],[60,1],[100,2,1,1,20])
  const hits=cross(p,5,{},{rootLength:23})
  assert.equal(hits.has(0),false)
  assert.equal(hits.get(1).offset,-23)
  assert.equal(cross(p,140,{},{rootLength:23}).get(2).offset,97)
})

test('a shared guide uses one median across the whole trace with no extra vote for revisiting a strand',()=>{
  const p=scene([20,0],[40,0,1,1,5.3],[70,0,1,1,20])
  const trace=rootLine(p,{x:0,y:100},{},{})
  assert.equal(trace({x:2,y:100}).size,0)
  trace({x:30,y:100});trace({x:60,y:100})
  const hits=trace({x:100,y:100})
  assert.equal(hits.size,1)
  close(hits.get(0).offset*.845+7,53)
  trace({x:60,y:100});trace({x:100,y:100})
  close(hits.get(0).offset*.845+7,53)
})

test('a freehand trace commits once, restores orbit and discards Escape, Alt and unchanged strokes',t=>{
  const p=scene([40],[100]),{w,h,fibers}=p
  for(let k=0;k<fibers.out.length;k+=3)
    fibers.out.set([(p.points[k]-w/2)*.001,(h/2-p.points[k+1])*.001,0],k)
  const camera=new T.OrthographicCamera(-.1,.1,.12,-.12,.01,3)
  camera.position.z=1;camera.updateMatrixWorld()
  const root=new T.Group(),model=new T.Scene(),fixed={project(){}}
  model.add(root)
  const studio={root,view:{fibers,guides:{visible:false}},styled:{zones:p.zones},contact:fixed,scalp:fixed,stop(){}}
  const classes=new Set()
  const canvas=Object.assign(new EventTarget(),{
    classList:{add:v=>classes.add(v),remove:v=>classes.delete(v)},
    getBoundingClientRect:()=>({width:w,height:h,left:0,top:0}),
    setPointerCapture(id){this.pointer=id},hasPointerCapture(id){return this.pointer===id},
    releasePointerCapture(){this.pointer=null}
  })
  const renderer={domElement:canvas,getRenderTarget(){},setRenderTarget(){},clear(){},render(){},
    readRenderTargetPixels(_t,_x,_y,_w,_h,bytes){bytes.fill(255)}}
  const stage={renderer,camera,scene:model,figure:{studio},render(){},orbit:{enabled:true}}
  const g=settings(),commits=[]
  const ctx={s:{look:{groom:g}},stage,error(e){throw e},edit(write,phase){commits.push(phase);write(this.s)}}
  const draw=new Proxy({},{get:()=>()=>{}})
  globalThis.window=new EventTarget()
  globalThis.document={createElement:()=>({style:{},remove(){},getContext:()=>draw}),body:{append(){}}}
  globalThis.devicePixelRatio=1
  t.after(()=>{delete globalThis.window;delete globalThis.document;delete globalThis.devicePixelRatio})
  const dispose=brush(ctx,{tool:'Roots',traceRootLine:true,rootShift:-99,strength:1})
  const fire=(type,x,y,key)=>{
    const target=key?window:canvas
    target.dispatchEvent(Object.assign(new Event(type),{button:0,pointerId:7,clientX:x,clientY:y,key}))
  }
  const start=()=>{fire('pointerdown',10,50);fire('pointermove',70,50)}
  for(const key of ['Escape','Alt']){
    start()
    assert.equal(stage.orbit.enabled,false)
    fire('keydown',0,0,key)
    fire('pointerup',130,100)
    assert.equal(stage.orbit.enabled,true)
    assert.equal(canvas.pointer,null)
    assert.deepEqual(g,settings())
  }
  start()
  assert.equal(commits.length,0)
  fire('pointerup',130,100)
  assert.equal(g.strandDetail,true)
  close(g.rootOffsets[0]*.845+7,50,.06)
  close(g.rootOffsets[1]*(.845+.32*.618034)+7,75,.06)
  start();fire('pointerup',130,100)
  fire('pointerdown',40,10);fire('pointerup',40,10)
  start();dispose()
  assert.deepEqual(commits,['commit'])
  assert.equal(g.edits.length,0)
  assert.equal(classes.size,0)
  assert.equal(stage.orbit.enabled,true)
  validateGroom(g,false)
})
