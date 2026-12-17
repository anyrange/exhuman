import test from 'node:test'
import assert from 'node:assert/strict'
import {Group,Vector3} from 'three'
import {rig} from '../../scripts/qa/shape.mjs'
import {bindRuntime,stateFor} from '../../src/app/runtime.js'
import {calculate,project} from '../../src/app/models.js'
import {HEAD,JOINTS} from '../../src/head/archive.js'
import {facePlayer} from '../../src/motion/face-player.js'
import {follower} from '../../src/portrait/surface.js'
import {folded} from '../../src/precision/solve/step.js'
import {exportCreatorBody,importCreatorBody} from '../../src/state/body.js'

const body=await rig(),head=await body.enableHead()
await head.enableCreator()
const petite=stateFor('asian','epic')
const rest=calculate(body,petite,{head:undefined}).rest
const landmarks=[9958,15954,2949,2970,17088]
const seam=new Set(),neck=[]
for(let i=0;i<body.triangles.length;i+=3){
  const tri=body.triangles.subarray(i,i+3)
  if(tri.some(v=>v>=HEAD))for(const v of tri)if(v<HEAD)seam.add(v)
  if(tri.every(v=>Math.abs(body.anchor[3*v])<.14&&Math.abs(body.anchor[3*v+1]-1.43)<.08))neck.push(...tri)
}
function difference(a,b){
  let peak=0
  for(let i=0;i<a.length;i++)peak=Math.max(peak,Math.abs(a[i]-b[i]))
  return peak
}

test('Petite keeps the collar fixed while fitting facial proportions and head scale',()=>{
  const initial=rest.positions.slice(),neutral=head.couple(rest,{})
  const settings={scale:1.05,values:{faceWidth:52,jawWidth:30},transforms:{neck:{translation:[0,3,0]}}}
  const fitted=head.couple(rest,settings)
  assert.equal(fitted,head.couple(rest,settings))
  assert.equal(fitted.head.coupled,true)
  assert.deepEqual(rest.positions,initial)
  assert.equal(fitted.joints,rest.joints)
  assert.deepEqual(fitted.positions.subarray(3*HEAD),initial.subarray(3*HEAD))
  assert.equal(seam.size,92)
  for(const v of seam)for(let i=3*v;i<3*v+3;i++)assert.equal(fitted.positions[i],initial[i])
  assert.ok(difference(fitted.positions,neutral.positions)>.004)
  assert.equal(folded(neck,initial,fitted.positions),false)

  // The cheek, brow and nose are rigidly attached to the head joint.
  // Their displacements include the authored scale exactly once.
  const {modelVertices}=head.neutral(settings)
  const pivot=3*head.binding(settings).jointNames.indexOf('head')
  const root=3*body.jointNames.indexOf('head')
  const scale=fitted.head.bodyScale
  assert.ok(Math.abs(scale-.987)<.002)
  for(const v of landmarks)for(let c=0;c<3;c++){
    const local=modelVertices[3*(JOINTS+v)+c]-modelVertices[pivot+c]
    const expected=rest.joints[root+c]+scale*.01*local
    assert.ok(Math.abs(fitted.positions[3*v+c]-expected)<1e-6)
  }
})

test('a reopened local sculpt follows the detail slider without moving the seam',async()=>{
  const data=await head.archiveFace({precision:{version:1,points:{17088:[0,0,3,25]}}})
  const preset=await head.openFaceState('dna:'+'a'.repeat(64),data)
  const [off,half,full]=[0,.5,1].map(detailScale=>head.couple(rest,{preset,detailScale}).positions)
  const tip=3*17088+2
  assert.ok(full[tip]-off[tip]>.0025)
  assert.ok(Math.abs(half[tip]-(full[tip]+off[tip])/2)<1e-6)
  for(const v of seam)for(let i=3*v;i<3*v+3;i++)assert.equal(full[i],off[i])
})

test('identity strength resets the full joined surface, including the lower jaw',()=>{
  const neutral=head.couple(rest,{}).positions
  const authored=head.couple(rest,{preset:'orion'}).positions
  assert.ok(difference(authored,neutral)>.002)
  const reset=head.couple(rest,{preset:'orion',globalDelta:0})
  assert.deepEqual(reset.positions,neutral)
})

test('an invalid body cannot replace a cached fit',()=>{
  const before=head.couple(rest,{})
  const joints=rest.joints.slice()
  joints[0]=NaN
  assert.throws(()=>head.couple({...rest,joints},{}),/body coordinates/)
  const positions=new Float32Array(rest.positions.length)
  assert.throws(()=>head.couple({...rest,positions},{}),/align/)
  assert.equal(head.couple(rest,{}),before)
})

test('an archived Petite body keeps the portrait and animated eyes and teeth aligned in pose',async()=>{
  const bytes=await exportCreatorBody(body,petite,null,s=>calculate(body,s))
  const file=await importCreatorBody(body,bytes)
  const s={...project('neutral'),sourceRaw:Array.from(file.raw),prior:file.prior}
  const ctx={s,file,body,runtime:{root:body}}
  bindRuntime(ctx)
  for(const pose of ['asianFitted','contrapposto']){
    s.pose=pose
    s.head={preset:'lena',scale:1.03}
    const before=ctx.fitIdentity(),initial=before.positions.slice()
    const animate=facePlayer(body,before,s.head,true)
    s.head={...s.head,expression:{jawOpen:.4,smile:.42,blink:.1,lookX:.17}}
    const after=ctx.fitIdentity(),preview=animate(after.head.raw)
    assert.equal(after.head.coupled,true)
    assert.ok(difference(initial,after.positions)>.005)
    assert.equal(folded(neck,initial,after.positions),false)
    assert.ok(difference(after.restPositions,preview.positions)<1e-6)
    for(const key of ['teeth','eyeLeft','eyeRight']){
      assert.ok(difference(before.head[key],after.head[key])>.001)
      assert.ok(difference(after.head[key],preview.head[key])<1e-6)
    }
    const portrait=new Group()
    follower(body.anchor,portrait)(after.positions,after.head.anchor)
    for(const v of landmarks){
      const point=new Vector3().fromArray(after.head.anchor,3*v).applyMatrix4(portrait.matrix)
      assert.ok(point.distanceTo(new Vector3().fromArray(after.positions,3*v))<.0002)
    }
  }
})
