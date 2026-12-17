import {test} from 'node:test'
import assert from 'node:assert/strict'
import {clothSheet} from '../../src/clothing/cloth-sheet.js'
import {supportField} from '../../src/clothing/support-field.js'
import {Quaternion,Vector3} from 'three'

test('free cloth falls under gravity, moves relative to the support and carries its embroidery',()=>{
  // A horizontal flap held only along its first row.
  const cut={positions:Float32Array.from(Array.from({length:25},(_,i)=>[(i%5)*40,1300,Math.floor(i/5)*40]).flat().concat([80,1300,160]))}
  const settings={warp:86,weft:78,shear:23,weight:92,bend:12,damping:22,thickness:1}
  const solve=clothSheet(cut,{start:0,end:26,w:4,h:4,cols:4,rows:4,closed:false,region:'train'})
  const frame=(dt,x=0,bend=12)=>{
    const p=cut.positions.map((value,k)=>value*.001+(k%3?0:x))
    solve(p,{...settings,bend},dt,{closest:()=>false},1)
    assert(p.every(Number.isFinite))
    assert.equal(p[1],Math.fround(1.3))
    assert.deepEqual(p.slice(66,69),p.slice(75,78))
    return p
  }
  const rest=frame(0)
  assert(rest[67]<1.28)
  const move=frame(1/30,.04)
  assert.equal(move[0],Math.fround(.04))
  assert(move[66]<rest[66]+.039)
  assert.deepEqual(frame(0),rest)
  assert(frame(0,0,95)[67]>rest[67])
})

// A 60 cm swatch with no avatar, no authored folds and a marker stitched
// to the middle of its free edge. The display grid is finer than the net.
function swatch(){
  const w=8,h=20,tip=h*(w+1)+4
  const vertices=Array.from({length:(w+1)*(h+1)},(_,i)=>[
    (i%(w+1)-w/2)*30,1300,Math.floor(i/(w+1))*30
  ])
  const marker=vertices.length
  vertices.push(vertices[tip])
  const cut={positions:Float32Array.from(vertices.flat())}
  const solve=clothSheet(cut,{start:0,end:vertices.length,w,h,cols:4,rows:10,closed:false,region:'train'})
  const fabric={warp:86,weft:78,shear:23,weight:92,bend:8,damping:32,friction:23,thickness:.65,selfCollision:true}
  const controls={pins:new Map()}
  const run=(dt=1/60,x=0)=>{
    const p=cut.positions.map((v,k)=>v*.001+(k%3?0:x))
    const seam=p.slice(0,3*(w+1))
    solve(p,fabric,dt,{closest:()=>false},1,null,controls)
    assert(p.every(Number.isFinite))
    assert.deepEqual(p.subarray(0,seam.length),seam)
    const point=p.slice(tip*3,tip*3+3)
    assert.deepEqual(point,p.subarray(marker*3,marker*3+3))
    return point
  }
  return {solve,tip,controls,run}
}

test('a sheet can fall through its full length and starts afresh after a seek',()=>{
  const {run,solve}=swatch()
  const hem=run(0)
  assert(Math.abs(hem[1]-.7)<.015&&Math.abs(hem[2])<.04)
  assert(!solve.active())
  const shift=run(1/60,.35)
  assert(Math.abs(shift[0]-.35)<.01&&Math.abs(shift[1]-.7)<.015)
  solve.reset()
  assert.deepEqual(run(),hem)
})

test('the grip, pin and release move the sheet and trim together until the cloth comes to rest',()=>{
  const {solve,controls,tip,run}=swatch()
  const rest=run(0)
  let held
  for(let i=1;i<=10;i++){
    controls.drag={i:tip,t:[0,rest[1]+.02*i,.016*i]}
    held=run()
  }
  assert(solve.active())
  assert(held[1]>rest[1]+.18)
  controls.drag=null
  controls.pins.set(tip,held)
  for(let i=0;i<120;i++)assert(Math.abs(run()[1]-held[1])<.01)
  assert(!solve.active())
  controls.pins.clear()
  const release=run()
  assert(solve.active())
  assert(release[1]>rest[1]+.14&&release[1]<held[1])
  let end
  for(let i=0;i<150;i++)end=run()
  assert(Math.abs(end[1]-rest[1])<.01)
  assert(!solve.active())
  assert.deepEqual(run(0),rest)
})

test('support follows reused skin and clothing buffers and lets a sheet leave the surface',()=>{
  const field=supportField([0,0,-1])
  const skin={positions:new Float32Array([0,1,0])}
  const skirt={positions:new Float32Array([0,1,-.1]),outward:true,thickness:.001}
  const pose={p:new Vector3(0,1,0),q:new Quaternion()}
  function depth(z,layers){
    field.fit(pose,skin,layers,.001)
    const p=new Float32Array([0,1,z])
    field.resolve(p,p.slice(),0,.3)
    return p[2]
  }
  assert(depth(0,[skirt])<-.11)
  assert.equal(depth(-.25,[skirt]),-.25)
  skirt.positions[2]=-.15
  assert(depth(0,[skirt])<-.16)
  assert(depth(0,[])>-.02)
  skin.positions[2]=-.09
  assert(depth(0,[])<-.095)
})

test('a refitted skin tree follows in-place changes even after repeated identical frames',async()=>{
  const {bodyColliders}=await import('../../src/clothing/cloth-contact.js')
  const body={triangles:new Uint32Array([0,1,2])}
  const frame={positions:new Float32Array([-.2,.9,0,.2,.9,0,0,1.2,0])}
  const at=z=>bodyColliders(body,frame)[0].tree.closest(0,1,z,.01,null)
  assert(at(0))
  assert(at(0))
  for(let k=2;k<frame.positions.length;k+=3)frame.positions[k]=.4
  assert(!at(0))
  assert(at(.4))
  assert(at(.4))
  for(let k=2;k<frame.positions.length;k+=3)frame.positions[k]=0
  assert(at(0))
})
