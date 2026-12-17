import {test} from 'node:test'
import assert from 'node:assert/strict'
import {Box3,Vector3} from 'three'
import {connectedPatch} from '../../src/clothing/fitted-patch.js'
import {advanceGrip,enrichPick,gripOffset,gripWeight,prepareGrip,resolveClearance,smoothGripStrain} from '../../src/clothing/fitted-grip.js'
import {bodyColliders,gripCollider,releaseGripCollider} from '../../src/clothing/cloth-contact.js'

const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-6,`${a} differs from ${b}`)
const damage={enabled:true,threshold:190,hold:1}
const nylon={weight:32,warp:46,weft:31,damping:24,friction:38}
function shellFor(region='leg'){
  // Two contiguous triangles with a split UV seam, plus a disconnected
  // piece nearly touching them. Vertex 7 is the duplicate of 1.
  const ref=new Float32Array([.1,.4,0, .12,.4,0, .1,.42,0, .12,.42,0,
    .1,.4,.001, .12,.4,.001, .1,.42,.001])
  const count=ref.length/3,origin=ref.slice(),normal=new Float32Array(ref.length)
  const position=new Float32Array(24)
  for(let i=0;i<count;i++){
    normal[3*i+2]=1
    origin[3*i+1]+=.1
    position.set([origin[3*i],origin[3*i+1],.00035],3*i)
  }
  position.set(position.subarray(3,6),21)
  return {count,origin,normal,ref,keys:[region],part:new Uint8Array(count),
    attrs:{position,damage:new Float32Array(count),contact:new Float32Array(count),lift:new Float32Array(count)},
    baseVertex:[0,1,2,3,4,5,6,1],restFaces:[0,7,2,1,3,2,4,5,6],
    geometry:{attributes:{foot:{array:new Float32Array(count).fill(region==='toe'?1:0)}}},
    collision:{left:.00035,right:.00035},settings:{width:0}}
}
function handle(shell,selection){
  const h={index:0,center:new Vector3().fromArray(shell.ref),radius:.125,
    goal:new Vector3(),velocity:new Vector3(),delta:new Vector3()}
  return prepareGrip(shell,h,selection)
}

test('a seam hit interpolates posed and rest anchors without snapping',()=>{
  const shell=shellFor(),face={a:0,b:7,c:2},point=new Vector3(.105,.51,.00035)
  const pick=enrichPick(shell,face,point,{index:0,region:'leg'})
  assert.deepEqual(pick.corners,[0,1,2])
  pick.barycentric.forEach((v,i)=>near(v,[.25,.25,.5][i]))
  near(pick.center.distanceTo(new Vector3(.105,.41,0)),0)
  const h=handle(shell,pick)
  point.set(0,0,0)
  near(h.start.distanceTo(new Vector3(.105,.51,.00035)),0)
  // Each corner samples the rounded profile at its actual distance to
  // the hit. Making all three weights 1 would flatten the tip.
  const weight=d=>(1-(Math.hypot(d,.004)-.004)/(Math.hypot(.125,.004)-.004))**2
  near(gripWeight(h,0),weight(Math.hypot(.005,.010)))
  near(gripWeight(h,1),weight(Math.hypot(.015,.010)))
  near(gripWeight(h,2),gripWeight(h,0))
  near(h.grip.influence,.75*gripWeight(h,0)+.25*gripWeight(h,1))
  assert.ok(gripWeight(h,3)>0&&gripWeight(h,3)<1)
  assert.equal(gripWeight(h,4),0)
  assert.equal(enrichPick(shell,{...face,c:0},point,{}),null)
  assert.equal(enrichPick(shell,face,point,{}),null)
})

test('surface reach respects openings and angular falloff while repairs can traverse intact topology',()=>{
  const shell=shellFor()
  shell.attrs.damage[1]=shell.attrs.damage[2]=1
  const h=handle(shell)
  assert.deepEqual(h.grip.ids,[0])
  shell.attrs.damage[0]=1
  const open=handle(shell)
  open.goal.z=.2
  assert.equal(advanceGrip(shell,open,damage,nylon,1/60,true),0)
  assert.equal(open.lift,0)
  const {distance}=connectedPatch(shell,[0],h.center,.118)
  near(distance[3],.04)
  assert.equal(distance[4],Infinity)
  shell.attrs.damage.fill(0)
  shell.normal[11]=-1
  prepareGrip(shell,h)
  assert.ok(gripWeight(h,1)>0)
  assert.equal(gripWeight(h,3),0)
})

test('deliberate uncapped demand advances a timed hold, hysteresis prevents threshold jitter',()=>{
  const shell=shellFor('toe'),h=handle(shell)
  const aim=ratio=>h.goal.set(0,0,.03*ratio)
  const step=(dt=1/60,held=true,d=damage)=>advanceGrip(shell,h,d,nylon,dt,held)
  aim(1.149)
  near(step(),0)
  aim(1.151)
  for(let i=0;i<27;i++){
    step()
    assert.ok(h.lift<=.03+1e-9)
  }
  assert.equal(h.progress,.45)
  aim(1.051)
  near(step(),28/60)
  aim(1.049)
  assert.equal(step(),0)
  aim(3)
  near(step(12),.05)
  assert.equal(step(1/60,true,{...damage,enabled:false}),0)
  for(let i=0;i<60;i++)step()
  assert.equal(h.progress,1)
  for(let i=0;i<60;i++)assert.equal(step(1/60,false),0)
  assert.deepEqual(h.vector,[0,0,0])
  assert.equal(h.velocity.lengthSq(),0)
})

test('custom hold times reach the partial run boundary independently of update rate',()=>{
  const shell=shellFor()
  for(const hz of [60,100,120]){
    const h=handle(shell)
    h.goal.z=.2
    const d={...damage,hold:10}
    for(let i=0;i<6.15*hz;i++)advanceGrip(shell,h,d,nylon,1/hz,true)
    assert.equal(h.progress,.615)
  }
})

test('scene follow and recoil match the 240 Hz spring at different presentation rates',()=>{
  for(const hz of [60,120,240]){
    const shell=shellFor(),h=handle(shell)
    h.goal.z=.04
    const step=held=>{
      for(let j=0;j<hz/60;j++)advanceGrip(shell,h,damage,nylon,1/hz,held)
      return h.lift
    }
    near(step(true),.005631531)
    for(let j=1;j<8;j++)step(true)
    near(h.lift,.042145869)
    for(let j=8;j<12;j++)step(true)
    near(step(false),.022182346)
    near(step(false),.008641794)
    for(let j=2;j<6;j++)step(false)
    assert.deepEqual(h.vector,[0,0,0])
    assert.equal(h.velocity.lengthSq(),0)
  }
})

test('foot gathering follows the pull plane, fades at contact and drops away on the leg',()=>{
  const shell=shellFor('toe'),h=handle(shell)
  near(h.radius,.0375)
  near(h.grip.limit,.03)
  const w=gripWeight(h,1)
  const tip=.05*h.radius
  near(w,(1-(Math.hypot(.02,tip)-tip)/(Math.hypot(h.radius,tip)-tip))**2)
  h.vector=[0,0,.03];h.lift=.03
  const [dx,dy,dz]=gripOffset(shell,h,1,.00035)
  near(dx*w,-.02*.85*w**3)
  near(dy,0)
  near(dz,.03)
  shell.normal.set([Math.sqrt(1-.125**2),0,.125],3)
  near(gripOffset(shell,h,1,0)[2],.015)
  shell.normal.set([1,0,0],3)
  assert.equal(new Vector3().fromArray(gripOffset(shell,h,1,0)).length(),0)
  const leg=handle(shellFor())
  leg.vector=h.vector;leg.lift=h.lift
  near(gripOffset(shell,leg,1,0)[0],0)
  near(gripOffset(shell,leg,1,0)[2],.03)
  const instep=shellFor()
  instep.ref[1]=.09
  const mid=handle(instep)
  near(mid.grip.limit,.065)
  near(mid.radius,.065*1.25)
})

test('an overextended grip shakes the knit alone and clears its tremor on release',()=>{
  const shell=shellFor(),h=handle(shell)
  h.goal.z=.12
  const step=(held=true,d=damage)=>advanceGrip(shell,h,d,nylon,1/60,held)
  near(step(true,{...damage,threshold:225}),0)
  for(let j=0;j<27;j++)step()
  assert.deepEqual(gripOffset(shell,h,0,0),h.vector)
  for(let j=27;j<54;j++)step()
  const [x,y,z]=gripOffset(shell,h,0,0)
  near(x,-.0018*Math.sin(2*Math.PI*.9*11))
  near(y,.0018*.65*Math.sin(2*Math.PI*.9*7))
  assert.ok(z>h.lift&&z<=h.lift+.003)
  assert.deepEqual(h.vector,[0,0,h.lift])
  step(false)
  assert.deepEqual(gripOffset(shell,h,0,0),h.vector)
  assert.equal(h.shake.lengthSq(),0)
})

test('inward movement never tears, lateral pull lifts within bounds and follows the current support',()=>{
  const shell=shellFor(),h=handle(shell)
  h.goal.set(0,0,-1)
  for(let i=0;i<30;i++)advanceGrip(shell,h,damage,nylon,1/30,true)
  assert.equal(h.progress,0)
  assert.equal(h.lift,0)
  h.goal.set(.3,0,0)
  for(let i=0;i<15;i++)advanceGrip(shell,h,damage,nylon,1/30,true)
  near(h.progress,.5)
  assert.ok(h.vector[0]<=h.grip.lateral&&h.lift<=.100001)
  const excess=.3*h.grip.gradient-.55
  near(h.vector[0],(.55+.3*excess/(.3+excess))/h.grip.gradient)
  near(h.vector[2],.04)
  prepareGrip(shell,h)
  near(h.progress,.5)
  shell.normal.set([1,0,0])
  for(let i=0;i<30;i++)advanceGrip(shell,h,damage,nylon,1/60,true)
  assert.ok(h.vector[0]>.09&&h.vector[2]<.001)
})

test('grip shading filters only lifted fabric and excludes holes',()=>{
  const shell=shellFor(),h=handle(shell),a=shell.attrs
  a.strain=Float32Array.of(1,0,10,0,1,0,0)
  a.knitMagnitude=a.strain.slice()
  a.lift.fill(.01)
  a.lift[1]=0
  a.damage[2]=1
  smoothGripStrain(shell,[h])
  for(const field of [a.strain,a.knitMagnitude]){
    assert.ok(field[0]>0&&field[0]<1)
    near(field[1],0)
    near(field[2],10)
    near(field[4],1)
  }
})

test('a moving grip tracks its material point in the screen plane without loading a stationary click',()=>{
  const shell=shellFor()
  const pick=enrichPick(shell,{a:0,b:7,c:2},new Vector3(.105,.51,.00035),{index:0,region:'leg'})
  pick.dragNormal=new Vector3(0,0,-1)
  const h=handle(shell,pick)
  const settle=()=>{for(let i=0;i<90;i++)advanceGrip(shell,h,damage,nylon,1/60,true)}
  // A loop can move the leg without any pointer motion.
  for(const i of pick.corners)shell.origin[3*i]+=.12
  settle()
  assert.equal(h.progress,0)
  near(h.lift,0)
  // Pull in screen space. Half the demand disappears as the leg follows.
  h.goal.set(.12,0,0)
  for(const i of pick.corners){shell.origin[3*i]-=.06;shell.origin[3*i+2]-=.15}
  settle()
  near(h.vector[2],.06*.35)
  near(h.progress,0)
  near(h.goal.x,.12)
})

test('swept clearance blocks a crossing, preserves the fit margin, and refits a moved obstacle',()=>{
  const shell=shellFor(),h=handle(shell)
  const positions=new Float32Array([0,0,.04,0,1,.04,1,0,.04])
  const body={triangles:new Uint32Array([0,1,2])},frame={positions}
  const original=positions.slice()
  h.lift=.08
  function pull(){
    shell.attrs.position[2]=.00035+.08
    shell.attrs.lift[0]=.08
    resolveClearance(shell,frame,body,[h])
  }
  pull()
  near(shell.attrs.position[2],.04-.00035)
  near(shell.attrs.lift[0],.04-.0007)
  assert.deepEqual(positions,original)
  const tree=bodyColliders(body,frame)[0].tree
  assert.equal(tree.sweep(.1,.5,.1,0,0,-.1,.00035),1)
  assert.equal(tree.sweep(.8,.8,0,0,0,.1,.00035),1)
  for(let i=2;i<positions.length;i+=3)positions[i]=.12
  pull()
  near(shell.attrs.position[2],.08035)
  assert.equal(tree,bodyColliders(body,frame)[0].tree)
})

test('a bounded grip collider tracks new buffers and admits skin that moves into range',()=>{
  const frame={positions:new Float32Array([0,0,.04,0,1,.04,1,0,.04, 0,0,.25,0,1,.25,1,0,.25])}
  const body={triangles:new Uint32Array([0,1,2,3,4,5])}
  // The first face crosses this volume while all its vertices lie outside.
  const box=new Box3(new Vector3(.08,.47,0),new Vector3(.12,.55,.1))
  const query=()=>gripCollider(body,frame,box)
  const sweep=tree=>tree.sweep(.1,.5,0,0,0,.1,0)
  const initial=query()
  assert.equal(initial.triangles.length,3)
  near(sweep(initial),.4)
  frame.positions=frame.positions.slice()
  for(let k=2;k<9;k+=3)frame.positions[k]=.05
  assert.equal(query(),initial)
  near(sweep(initial),.5)
  for(let k=11;k<18;k+=3)frame.positions[k]=.54
  assert.equal(query(),initial)
  releaseGripCollider(body)
  const rebuilt=query()
  assert.notEqual(rebuilt,initial)
  for(let k=11;k<18;k+=3)frame.positions[k]=.02
  const changed=query()
  assert.notEqual(changed,rebuilt)
  near(sweep(changed),.2)
  const full=bodyColliders(body,frame)[0].tree
  assert.equal(query(),full)
  assert.equal(sweep(changed),sweep(full))
})

test('a sparse refit updates every branch containing a point that left its old bounds',()=>{
  const p=[]
  for(let i=0;i<32;i++){
    const z=i*.05
    p.push(0,0,z,0,1,z,1,0,z)
  }
  const body={triangles:Uint32Array.from({length:p.length/3},(_,i)=>i)}
  const frame={positions:Float32Array.from(p)}
  const tree=bodyColliders(body,frame)[0].tree
  const hit=z=>tree.closest(.2,.3,z,.001)
  assert.ok(hit(0))
  for(let k=2;k<9;k+=3)frame.positions[k]=2
  assert.equal(bodyColliders(body,frame)[0].tree,tree)
  assert.equal(hit(0),false)
  assert.ok(hit(2))
  near(tree.sweep(.2,.3,1.9,0,0,.2,0),.5)
  assert.ok(hit(.4))
})

test('sliding over a shallow knee fold preserves tangential travel and surface clearance',()=>{
  const shell=shellFor(),h=handle(shell)
  // Local support z=.08*(x-.1). A horizontal 20 mm drag of the stitch
  // crosses the face almost immediately, even though the knee is smooth.
  const body={triangles:new Uint32Array([0,1,2])}
  const frame={positions:new Float32Array([0,0,-.008,1,0,.072,0,1,-.008])}
  h.lift=.02
  h.grip.ids=[0]
  shell.attrs.position[0]+=.02
  resolveClearance(shell,frame,body,[h])
  const [x,,z]=shell.attrs.position
  near(x,.12)
  near(z,.08*(x-.1)+.00035*Math.hypot(1,.08))
  near(shell.attrs.lift[0],z-.00035)
})
