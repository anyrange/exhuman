import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import {strToU8,zipSync,unzipSync} from 'fflate'
import {N,stride,guides,children,settings,style,validateGroom} from '../../src/hair-studio/curves.js'
import {commitTrim,trimFibers} from '../../src/hair-studio/trim.js'
import {shapeStroke,commitShape} from '../../src/hair-studio/shape-stroke.js'
import {shapeTool} from '../../src/hair-studio/lock-shape.js'
import {sculptStroke} from '../../src/hair-studio/sculpt.js'
import {pickLocks} from '../../src/hair-studio/lock-picker.js'
import {bake,readStyle} from '../../src/hair-studio/bake.js'
import {simulate,dt,shakeForce} from '../../src/hair-studio/dynamics.js'
import {earColliders,fromScalp} from '../../src/hair-studio/scalp-field.js'
import {fromContact,size} from '../../src/hair-studio/contact.js'
import {motionSettings} from '../../src/motion/preview-rest-settings.js'

const near=(a,b,tol=.02)=>assert.ok(Math.abs(a-b)<tol,a+' vs '+b)
const at=(x,y)=>({x,y})
function fixture(perspective=false){
  const camera=perspective?new T.PerspectiveCamera(30,1,.01,10):new T.OrthographicCamera(-.2,.2,.2,-.2,.01,10)
  camera.zoom=1.2;camera.updateProjectionMatrix()
  camera.position.set(.11,1.6,1)
  camera.rotation.y=.12;camera.updateMatrixWorld()
  const root=new T.Group()
  root.position.y=1.55;root.rotation.set(.2,.43,.04);root.scale.set(.8,1.1,.94)
  root.updateMatrixWorld()
  const fromView=root.matrixWorld.clone().invert().multiply(camera.matrixWorld)
  const toView=fromView.clone().invert(),m=camera.projectionMatrix.elements
  function project(path){
    const p=path.slice(),v=new T.Vector3()
    for(let k=0;k<p.length;k+=3){
      v.fromArray(p,k).applyMatrix4(toView)
      p[k+2]=-v.z
      v.applyMatrix4(camera.projectionMatrix)
      p[k]=(1+v.x)*200;p[k+1]=(1-v.y)*200
    }
    return p
  }
  // Two overlapping layers. Each guide controls two distinct followers.
  const src=new Float32Array(2*stride),roots=new Float32Array(6)
  const fibers=new Float32Array(4*stride),links=Uint16Array.of(0,0,1,1)
  for(let i=0;i<4;i++)for(let j=0;j<N;j++){
    const depth=1+links[i]*.08+j*.002
    const x=170+(i%2)*3,y=55+j*10,w=perspective?depth:1
    const p=new T.Vector3((x-200)*w/(200*m[0]),(200-y)*w/(200*m[5]),-depth).applyMatrix4(fromView)
    p.toArray(fibers,i*stride+j*3)
    if(i%2===0){
      p.toArray(src,links[i]*stride+j*3)
      if(!j)p.toArray(roots,links[i]*3)
    }
  }
  const base={cut:'custom',strandOnly:true,src,fibers,links}
  const groom={...settings(),clump:0,frizz:0,density:4}
  function draw(s=groom){
    const result=children(base,style(base,s,roots),s)
    trimFibers(base,result,s)
    return {w:400,h:400,perspective,points:project(result.out),fibers:result,depth:()=>Infinity}
  }
  function begin(start,options={}){
    const view=draw(),hits=pickLocks(view,start,{size:8,strength:100,...options})
    return shapeStroke(view,hits,camera,root)
  }
  return {camera,root,base,groom,roots,begin,draw}
}

for(const perspective of [false,true])test('Shape follows an S curve in '+(perspective?'perspective':'orthographic')+' view without changing depth or roots',()=>{
  const {base,groom,draw,begin}=fixture(perspective)
  const before=draw(),source=base.fibers.slice(),start=at(170,105)
  const stroke=begin(start)([start,at(192,143),at(142,208),at(184,285)])
  assert.deepEqual(stroke.hits.map(h=>h[0]),[0])
  commitShape(groom,stroke)
  const result=draw()
  for(let i=0;i<4;i++){
    const k=i*stride
    assert.deepEqual(result.fibers.out.slice(k,k+18),before.fibers.out.slice(k,k+18))
    if(i>1)assert.deepEqual(result.fibers.out.slice(k,k+stride),before.fibers.out.slice(k,k+stride))
    else{
      assert.ok(result.points[k+9*3]>180&&result.points[k+15*3]<154)
      near(result.points[k+stride-3],184+3*i)
      near(result.points[k+stride-2],285)
    }
    for(let j=0;j<N;j++)near(result.points[k+3*j+2],before.points[k+3*j+2],.000015)
  }
  assert.deepEqual(base.fibers,source)
  assert.deepEqual(draw({...groom,density:2}).points.slice(0,stride),result.points.slice(0,stride))
})

test('a partial trace carries the remaining length and respects brush falloff',()=>{
  const {begin,draw,groom}=fixture()
  const start=at(170,95),trace=begin(start,{strength:50})
  assert.equal(trace([start]),undefined)
  assert.equal(trace([start,at(171,95)]),undefined)
  assert.equal(trace([start,at(172,95),at(168,95),start]),undefined)
  assert.equal(trace([start,at(170,285)]),undefined)
  const stroke=trace([start,at(175,95),at(190,95)])
  assert.deepEqual(stroke,trace([start,at(190,95)]))
  commitShape(groom,stroke)
  const {points}=draw()
  for(let j=10;j<N;j++){
    near(points[j*3],180)
    near(points[j*3+1],45+j*10)
  }
  // A hard right-angle stroke rounds off over several knots.
  assert.ok(points[5*3]>173&&points[5*3]<175)
})

test('trimmed strands keep their guide stations in editable styles and baked motion',async t=>{
  const {base,roots,begin,groom,draw}=fixture()
  commitTrim(groom,[[0,8.5]])
  const before=draw(),start=at(170,90)
  const stroke=begin(start)([start,at(190,105),at(190,140)])
  assert.equal(stroke.hits[0][1][0],4)
  commitShape(groom,stroke)
  const {points,fibers}=draw()
  assert.equal(fibers.times[N-1],8.5)
  near(points[stride-3],190,.2)
  for(let i=0;i<N;i++)if(fibers.times[i]<=3)
    assert.deepEqual(points.slice(i*3,i*3+3),before.points.slice(i*3,i*3+3))
  // Intercept the export in memory. Use the editor's actual archive writer.
  const doc=globalThis.document,downloads=[]
  globalThis.document={body:{append(){}},createElement:()=>({click(){downloads.push(this.href)},remove(){}})}
  t.after(()=>{if(doc)globalThis.document=doc;else delete globalThis.document})
  t.mock.method(URL,'createObjectURL',blob=>blob)
  t.mock.method(globalThis,'setTimeout',()=>{})
  const styled=style(base,groom,roots),studio={styled,view:{fibers}}
  const ctx={stage:{figure:{studio}},s:{name:'Test',look:{groom,hairColor:'#abcfed'}}}
  await bake(ctx,'style')
  const reopened=readStyle(await downloads[0].arrayBuffer()).groom
  assert.deepEqual(reopened.edits,groom.edits)
  assert.deepEqual(draw(reopened).fibers,fibers)
  assert.notDeepEqual(motionSettings(reopened),motionSettings({...groom,edits:groom.edits.slice(0,1)}))
  await bake(ctx,'motion')
  const clip=unzipSync(new Uint8Array(await downloads[1].arrayBuffer()))
  assert.deepEqual(clip['rest.f32'],new Uint8Array(styled.out.buffer))
  assert.deepEqual(clip['fibers.f32'],new Uint8Array(fibers.out.buffer))
  assert.deepEqual(clip['guide-times.f32'],new Uint8Array(fibers.times.buffer))
  const poses=new Float32Array(clip['guides.f32'].slice().buffer)
  assert.equal(poses.length,90*styled.out.length)
  assert.ok(poses.every(Number.isFinite))
  for(let i=0;i<poses.length;i+=stride){
    const root=i%styled.out.length
    assert.deepEqual(poses.subarray(i,i+3),styled.out.subarray(root,root+3))
  }
})

test('a tip between guide knots reaches the cursor after a trace or direct tip pull',()=>{
  for(const end of [8.1,8.5,8.875])for(const fromTip of [true,false]){
    const {begin,groom,draw}=fixture(true)
    commitTrim(groom,[[0,end]])
    const start=at(170,fromTip?55+10*end:90),finish=at(225,112)
    const before=draw()
    commitShape(groom,begin(start)([start,finish]))
    const {points}=draw()
    near(points[stride-3],finish.x)
    near(points[stride-2],finish.y)
    near(points[stride-1],before.points[stride-1],.000015)
  }
})

test('the strand worker matches a local simulation after Shape and buffer reuse',async t=>{
  const {base,roots,begin,groom}=fixture()
  const start=at(170,85)
  commitShape(groom,begin(start)([start,at(195,150),at(146,200),at(191,285)]))
  const styled=style(base,groom,roots),kick=[.2,0,0]
  const scalp=new Uint8Array(160*96),contact=new Uint8Array(size.reduce((a,b)=>a*b)).fill(255)
  const local=simulate(styled,groom,earColliders,fromScalp(scalp),fromContact(contact))
  const prev=Object.getOwnPropertyDescriptor(globalThis,'self')
  t.after(()=>{if(prev)Object.defineProperty(globalThis,'self',prev);else delete globalThis.self})
  let pose,clock=0
  globalThis.self={postMessage:(data,transfer)=>{pose=structuredClone(data,{transfer})}}
  await import('../../src/hair-studio/strand-worker.js')
  self.onmessage({data:structuredClone({styled,kick,scalp,contact})})
  const {stiffness,damping,wind}=groom
  for(const until of [.1,.3]){
    self.onmessage({data:{settings:{stiffness,damping,wind},until,pose}})
    for(;clock<until;clock+=dt)local.step(clock,shakeForce(clock),clock<.09?kick:undefined)
    assert.deepEqual(pose,local.delta)
    assert.ok(pose.every(Number.isFinite)&&pose.some(Boolean))
    assert.deepEqual(pose.subarray(0,3),new Float32Array(3))
  }
})

test('tip pulls stay bounded and merge across traces without mutating previous snapshots',()=>{
  const {begin,groom,draw}=fixture()
  const first=at(170,285),preTip=at(170,275)
  assert.equal(begin(preTip)([preTip,first]),undefined)
  commitShape(groom,begin(first)([first,at(200,285)]))
  near(draw().points[stride-3],200)
  const old=groom.edits[0],previous=structuredClone(old)
  const second=at(170,155)
  commitShape(groom,begin(second)([second,at(180,170),at(202,285)]))
  assert.equal(groom.edits.length,1)
  assert.deepEqual(old,previous)
  validateGroom(groom,false)
  const bounded=begin(second)([second,at(9400,100)])
  assert.ok(bounded.hits[0][1].every(v=>Math.abs(v)<=18000))
})

test('large mixed sessions compact across color edits and respect smoothing order',()=>{
  const groom=settings(),path=[1,...new Array(stride-3).fill(1000)]
  const hits=Array.from({length:guides},(_,i)=>[i,path])
  const brush={op:'Tint',t:.9,delta:[0,0,0],hits:[[0,.2]]}
  for(let i=0;i<16;i++){
    commitShape(groom,{op:'Shape',hits})
    groom.edits.push(brush)
  }
  assert.equal(groom.edits.filter(e=>e.op==='Shape').length,1)
  assert.equal(groom.edits[0].hits[0][1][1],16000)
  assert.equal(path[1],1000)
  groom.edits.push({...brush,op:'Smooth'})
  commitShape(groom,{op:'Shape',hits:[[0,[23,103,125,99]]]})
  assert.equal(groom.edits.at(-1).op,'Shape')
  assert.equal(groom.edits.at(-2).op,'Smooth')
  const recipe=strToU8(JSON.stringify({version:1,color:'#abcdef',groom}))
  assert.ok(recipe.byteLength<250000)
  assert.deepEqual(readStyle(zipSync({'style.json':recipe})).groom,groom)
})

test('reversing a shape leaves tint alone and large sums retain both strokes',()=>{
  const groom=settings(),tint={op:'Tint',t:.9,delta:[0,0,0],hits:[[0,.2]]}
  const tip=x=>({op:'Shape',hits:[[0,[N-1,x,0,0]]]})
  groom.edits.push(tip(4000),tint)
  commitShape(groom,tip(-4000))
  assert.deepEqual(groom.edits,[tint])
  for(let i=0;i<3;i++)commitShape(groom,tip(18000))
  assert.deepEqual(groom.edits,[tint,tip(36000),tip(18000)])
  validateGroom(groom,false)
})

test('archive validation rejects malformed, unbound and duplicate shape edits',()=>{
  for(const hits of [null,[],[null],[[0,null]],[[0,[]]],[[0,[0,...new Array(stride).fill(0)]]],
    [[480,[23,1,2,3]]],[[0,[23,1,2,3]],[0,[23,1,2,3]]],[[0,[22,1,2,3]]],
    [[0,[23,1,2,3,4]]],[[0,[23,1,NaN,3]]],[[0,[23,.5,2,3]]],[[0,[23,1,2,50001]]]])
    assert.throws(()=>validateGroom({...settings(),edits:[{op:'Shape',hits}]},false),/Invalid hairstyle data/)
})

test('one drag previews without a refit, cancels cleanly and commits only on release',t=>{
  const {camera,root,base,groom,roots,draw}=fixture()
  let pending,captured,cursor,brushing=false,commits=0,depthPasses=0
  const classes=new Set()
  const canvas=Object.assign(new EventTarget(),{
    classList:{add:name=>classes.add(name),remove:name=>classes.delete(name)},
    getBoundingClientRect:()=>({left:12,top:30,width:400,height:400}),
    setPointerCapture:id=>captured=id,hasPointerCapture:id=>id===captured,releasePointerCapture:()=>captured=null
  })
  const ink={scale(){},clearRect(){},beginPath(){},lineTo(){},stroke(){},fillRect(){}}
  const globals={
    window:new EventTarget(),devicePixelRatio:2,
    document:{body:{append(ring){cursor=ring}},createElement:()=>({style:{},remove(){},getContext:()=>ink})},
    requestAnimationFrame:fn=>{pending=fn;return 1},cancelAnimationFrame:()=>{pending=null}
  }
  for(const [key,value] of Object.entries(globals)){
    const original=Object.getOwnPropertyDescriptor(globalThis,key)
    globalThis[key]=value
    t.after(()=>{if(original)Object.defineProperty(globalThis,key,original);else delete globalThis[key]})
  }
  const data=new Float32Array(2*N*4)
  const view={motion:{image:{data}},fibers:draw().fibers,guides:{visible:false}}
  const studio={root,base,view,styled:style(base,groom,roots),scalp:{project(){}},contact:{project(){}},
    stop(){data.fill(0)},brush(enabled){brushing=enabled}}
  const renderer={domElement:canvas,setRenderTarget(){},getRenderTarget(){},render(){},clear(){},
    readRenderTargetPixels(target,x,y,w,h,bytes){depthPasses++;bytes.fill(255)}}
  const stage={renderer,camera,figure:{studio},scene:new T.Scene(),orbit:{enabled:true},model:{},render(){}}
  const messages=[],ctx={stage,s:{look:{groom}},notify:m=>messages.push(m),error:assert.fail,
    edit(write){commits++;write(this.s)}}
  const ui={tool:'Shape',size:10,strength:100,brushDepth:10}
  const stop=shapeTool(ctx,ui)
  assert.ok(classes.has('scissors-active'))
  function send(type,x=170,y=105,extra={}){
    canvas.dispatchEvent(Object.assign(new Event(type),{pointerId:42,button:0,clientX:x+12,clientY:y+30,...extra}))
  }
  send('pointerdown',170,105,{altKey:true})
  stage.model.preview={};send('pointerdown');stage.model.preview=null
  assert.equal(depthPasses,0)
  assert.match(messages.pop(),/Pause/)
  ui.guideFilter=new Set()
  send('pointerdown')
  assert.match(messages.pop(),/visible lock/)
  assert.equal(brushing,false)
  ui.guideFilter=new Set([0])
  send('pointerdown')
  assert.equal(captured,42)
  assert.equal(stage.orbit.enabled,false)
  assert.equal(brushing,true)
  send('pointermove',201,142);send('pointermove',157,205)
  pending()
  assert.ok(data.some(Boolean))
  assert.equal(depthPasses,2)
  assert.equal(groom.edits.length,0)
  window.dispatchEvent(Object.assign(new Event('keydown'),{key:'Escape'}))
  send('pointerup',165,250)
  assert.equal(brushing,false)
  assert.equal(data.some(Boolean),false)
  assert.equal(commits,0)
  assert.equal(stage.orbit.enabled,true)
  assert.equal(captured,null)
  for(const event of ['pointercancel','lostpointercapture','pointermove','pointerup']){
    send('pointerdown');send('pointermove',193,188);pending()
    send(event,193,219,{altKey:true})
    assert.equal(stage.orbit.enabled,true)
    assert.equal(captured,null)
    assert.equal(data.some(Boolean),false)
    assert.equal(commits,0)
  }
  send('pointerdown');send('pointermove',193,188)
  ui.tool='Orbit';pending()
  assert.equal(captured,null)
  ui.tool='Shape'
  send('pointerdown');send('pointermove',193,188)
  ctx.s.look.groom=structuredClone(groom)
  send('pointerup',193,219)
  assert.equal(commits,0)
  assert.equal(captured,null)
  ctx.s.look.groom=groom
  send('pointerdown');send('pointermove',199,145);send('pointerup',193,285)
  assert.equal(commits,1)
  assert.equal(groom.edits.length,1)
  near(draw().points[stride-3],193)
  assert.equal(pending,null)
  send('pointerdown');send('pointermove',160,150)
  stop()
  send('pointerup')
  assert.equal(classes.size,0)
  assert.equal(commits,1)
  assert.equal(stage.orbit.enabled,true)
  assert.equal(captured,null)
  // A proportional brush shares the same protection and undo handling,
  // but only needs a drag vector and the radius indicator.
  const samples=[]
  const unbind=shapeTool(ctx,ui,(projection,hits,cam,skull)=>{
    assert.equal(cam,camera)
    assert.equal(skull,root)
    assert.equal(projection.w,400)
    return points=>{
      samples.push(structuredClone(points))
      return {op:'Shape',hits:[[hits[0].id,[23,100,0,0]]]}
    }
  })
  send('pointerdown');send('pointermove',220,175);send('pointermove',205,190)
  pending()
  assert.equal(cursor.hidden,false)
  assert.equal(cursor.style.left,'217px')
  assert.deepEqual(samples[0],[at(170,105),at(205,190)])
  near(data[4*(N-1)],.001,.000001)
  send('pointerup',201,192)
  assert.deepEqual(samples[1],[at(170,105),at(201,192)])
  assert.equal(cursor.hidden,true)
  assert.equal(commits,2)
  assert.equal(groom.edits.length,1)
  unbind()
  // Only the hidden layer is selected. A through-layer Sculpt works
  // directly on the guides, without reading a depth buffer or front hair.
  Object.assign(ui,{tool:'Sculpt',through:true,guideFilter:new Set([1])})
  const priorDepth=depthPasses
  const release=shapeTool(ctx,ui,(...args)=>sculptStroke(studio.styled,ui,...args))
  send('pointerdown');send('pointermove',193,145);pending()
  assert.equal(depthPasses,priorDepth)
  assert.equal(data.subarray(0,N*4).some(Boolean),false)
  assert.equal(data.subarray(N*4).some(Boolean),true)
  send('pointerup',193,145)
  assert.equal(commits,3)
  assert.deepEqual(groom.edits[0].hits.map(([i])=>i),[0,1])
  ui.singleGuide=true
  send('pointerdown')
  assert.equal(depthPasses,priorDepth+1)
  assert.match(messages.pop(),/visible lock/)
  assert.equal(captured,null)
  release()
})
