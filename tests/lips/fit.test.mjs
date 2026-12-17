import test from 'node:test'
import assert from 'node:assert/strict'
import {data,head as rig,pose} from '../../scripts/precision/measure.mjs'
import {fitLips,projectLips} from '../../src/lips/fit.js'
import {Euler,Quaternion,Vector3} from 'three'

function mouth(open=0){
  const line=offset=>Array.from({length:17},(_,i)=>{
    const x=i/16
    return [30+x*160,100+Math.sin(Math.PI*x)*offset]
  })
  return {upper:line(-23),innerUpper:line(-open),innerLower:line(open),lower:line(28)}
}

test('a rotated open crop drives the real jaw and shared shape without overwriting unrelated edits',async()=>{
  const trace=mouth(8)
  for(const points of Object.values(trace))for(const p of points)p[1]+=(p[0]-110)*.16
  const head={preset:'neutral',values:{noseWidth:8},expression:{blink:.15},anatomy:{left:{jawSet:8}}}
  const copy=structuredClone(head)
  const r=await fitLips({data,rig,head,trace})
  assert.deepEqual(head,copy)
  assert.ok(r.after<.6*r.before)
  assert.ok(r.head.expression.jawOpen>.05)
  assert.equal(r.head.values.noseWidth,8)
  assert.equal(r.head.expression.blink,.15)
  assert.equal(r.head.values.mouthWidth,undefined)
  assert.equal(r.head.values.mouthHeight,undefined)
  assert.deepEqual(r.head.anatomy.left,{...r.head.anatomy.right,jawSet:8})
  const {yaw,pitch,roll,x,y,height}=r.view
  const rot=new Quaternion().setFromEuler(new Euler(pitch,yaw,roll,'YXZ')).invert()
  const positions=pose(r.head)
  for(const [i,v] of [[12074,trace.upper[0]],[6135,trace.upper.at(-1)]]){
    const p=new Vector3().fromArray(positions,i*3).multiplyScalar(1000).sub(new Vector3(0,1602,55)).applyQuaternion(rot)
    const scale=Math.hypot(160,160*.16)/(.77*height)
    assert.ok(Math.abs(110+(p.x+x)*scale-v[0])<1e-4)
    assert.ok(Math.abs(100-(p.y+y)*scale-v[1])<1e-4)
  }
})

test('portrait anchors constrain mouth width and height, with a frozen expression',async()=>{
  const trace={...mouth(),face:{eyeCenter:[110,-162],eyeWidth:315,eyeAngle:0}}
  const head={preset:'neutral',expression:{smile:.04}}
  const first=projectLips({data,rig,head,trace})
  const r=await fitLips({data,rig,head,trace,expression:false})
  assert.equal(r.placement.portrait,true)
  assert.ok(Math.abs(r.placement.widthError)<Math.abs(first.placement.widthError))
  assert.ok(Math.abs(r.placement.levelError)<Math.abs(first.placement.levelError))
  assert.deepEqual(r.head.expression,head.expression)
  assert.ok(r.after<r.before)
})

test('invalid traces and cancellation stop without writing to the live head',async()=>{
  const head={preset:'neutral'},trace=mouth(),ctrl=new AbortController()
  await assert.rejects(fitLips({data,rig,head,trace:{}}),/corners/)
  await assert.rejects(fitLips({data,rig,head,trace,signal:ctrl.signal,progress:()=>ctrl.abort()}),{name:'AbortError'})
  assert.deepEqual(head,{preset:'neutral'})
})

test('precision pins and asymmetric refinement respect the original snapshot',async()=>{
  const head={preset:'neutral',precision:{version:1,strength:1,points:{6135:[0,0,0,15]}}}
  const start=pose(head).slice(3*6135,3*6135+3)
  const r=await fitLips({data,rig,head,trace:mouth(),expression:false,asymmetry:true})
  const end=pose(r.head).slice(3*6135,3*6135+3)
  assert.ok(Math.hypot(...start.map((v,i)=>end[i]-v))<=.0001)
  assert.ok(r.after<=r.before)
})

test('a light-dark-light transition below a closed mouth supports a visible ledge',async()=>{
  const trace=mouth(),width=224,height=170,rgba=new Uint8ClampedArray(width*height*4).fill(185)
  for(let y=127;y<136;y++)rgba.fill(56,y*width*4,(y+1)*width*4)
  const r=await fitLips({data,rig,trace,head:{preset:'neutral'},image:{width,height,data:rgba}})
  assert.ok(r.head.anatomy.left.lowerUndercut>10)
  assert.ok(r.head.anatomy.left.lowerShelf>10)
})

test('the portrait preview and fitted curves agree at both corners and inside the lips under pitch, yaw and roll',async()=>{
  const {mouthFrame}=await import('../../src/lips/preview.js')
  const {portraitCamera}=await import('../../src/app/auto-align/portrait-sampler.js')
  const trace=mouth(5)
  for(const points of Object.values(trace))for(const p of points)p[1]+=(p[0]-110)*.22
  const head={preset:'neutral',expression:{jawOpen:.17}}
  const model={positions:pose(head),joints:[0,1.55,.01]}
  const ctx={body:{jointNames:['head']}}
  const photo={width:640,height:396,ratio:640/396}
  for(const pitch of [-.25,.21]){
    const report=projectLips({data,rig,head,trace,view:{yaw:.19,pitch}})
    const frame=mouthFrame(ctx,model,report.view,trace,false)
    const camera=portraitCamera(frame,photo,new Vector3(0,1.602,.034))
    const line=report.lines.innerUpper,scale=640*.77/Math.hypot(160,160*.22)
    for(const [vertex,[x,y]] of [[12074,line[0]],[6135,line.at(-1)],[2905,line[12]],[12691,report.lines.innerLower[12]]]){
      const p=new Vector3().fromArray(model.positions,vertex*3).project(camera)
      assert.ok(Math.abs(p.x*320-(x-110)*scale)<.01)
      assert.ok(Math.abs(-p.y*198-(y-100)*scale)<.01)
    }
  }
})

test('corner contact localizes an aperture and releases with the jaw',()=>{
  const model=(jawOpen,lipContact)=>pose({preset:'neutral',expression:{jawOpen,lipContact}})
  const gap=(p,a,b)=>1000*(p[3*a+1]-p[3*b+1])
  const open=model(.2,0),held=model(.2,.8)
  for(const jaw of [.05,.1,.2,.25,.4]){
    const held=model(jaw,1)
    assert.ok(gap(held,3234,3378)>0)
    assert.ok(gap(held,3259,3401)<.7*gap(model(jaw,0),3259,3401))
  }
  assert.ok(gap(open,3234,3378)-gap(held,3234,3378)>1)
  assert.ok(Math.abs(gap(open,2905,12691)-gap(held,2905,12691))<.05)
  assert.deepEqual(model(0,1),model(0,0))
})

test('a body-specific projection supplies reported scores and the visible overlay',async()=>{
  const trace=mouth(6),head={preset:'neutral'}
  const {lipProjection}=await import('../../src/lips/fit-projection.js')
  const measure=h=>{
    const p=pose(h)
    p[3*2905+1]+=.00065
    return p
  }
  const r=await fitLips({data,rig,head,trace,measure})
  const projection=lipProjection(rig,trace)
  const expected=projection.project(measure(r.head),r.view)
  assert.equal(r.before,projection.project(measure(head)).error)
  assert.equal(r.after,expected.error)
  assert.deepEqual(r.lines,expected.lines)
})

test('registration compensates for an oblique view without moving pigment across the seal',async()=>{
  const {registerChart}=await import('../../src/lips/registration.js')
  const body={anchor:data.anchor,engine:'epic'}
  const chart=new Uint8ClampedArray(512*256*4)
  for(let i=0;i<chart.length;i+=4)chart.set([i/4%512>>1,i<chart.length/2?30:180,80,255],i)
  const orig=chart.slice()
  const positions=pose({expression:{jawOpen:.12,purse:.07}})
  const forward=registerChart(chart,body,positions,{})
  const turned=registerChart(chart,body,positions,{yaw:.38,pitch:.14,roll:-.13})
  assert.deepEqual(orig,chart)
  assert.ok(turned.some((v,i)=>i%4===0&&Math.abs(v-forward[i])>5))
  assert.ok(turned.every((v,i)=>i%4===0||v===orig[i]))
  assert.deepEqual(registerChart(chart,body,new Float32Array(positions.length),{}),orig)
})
