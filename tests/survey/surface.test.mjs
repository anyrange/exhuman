import {test} from 'node:test'
import assert from 'node:assert/strict'
import {rig,read} from '../../scripts/qa/shape.mjs'
import {calculate,project as template} from '../../src/app/models.js'
import {garmentField} from '../../src/studio/fabric.js'
import {updateHelpers} from '../../src/epic/bind.js'
import {surfaceControls} from '../../src/survey/surface.js'
// Exercise the legacy section editor against its original calibrated input.
import {legacyDetail} from '../../src/survey/legacy.js'
const sectionMeasurements={0:168.16,1:82,3:65,4:63.8,6:77,7:87,10:30,11:50,12:32,13:33,
  15:27.3,16:22.5,17:24,18:22,19:15.7,21:33,25:22.2,26:18,27:-1.3,28:1.35,29:-.3}
const b=await rig()
const sourceRaw=Array.from(b.fitter.fit(sectionMeasurements,{extended:true,priorWeight:.09,polish:2,refine:2}).raw)
const project=key=>({...template(key),sourceRaw,custom:true,clean:true,detail:structuredClone(legacyDetail)})
await b.enableReference()

test('Final section geometry drives Epic surface and dependent helpers',()=>{
  assert.equal(typeof b.native.updateBind,'function')
  const state=project('asian')
  for(const lift of [0,14,20]){
    state.detail.sections.surface.bustLift=lift
    const {restPositions:p,restJoints:j}=calculate(b,state)
    const copy=j.slice(),native=j.slice()
    for(const [,k] of b.surface)copy.fill(0,3*k,3*k+3)
    for(const [k] of b.dependent)copy.fill(0,3*k,3*k+3)
    native.set(copy)
    b.native.updateBind(p,native)
    updateHelpers(b,p,copy)
    for(let i=0;i<j.length;i++){
      assert.ok(Math.abs(j[i]-native[i])<1e-6)
      assert.ok(Math.abs(j[i]-copy[i])<1e-6)
    }
  }
})
test('Each shaping control changes the torso while preserving the extremities',()=>{
  const original=calculate(b,project('asian')).restPositions.slice()
  for(const [name,minLabel,min] of surfaceControls){
    const s=project('asian')
    s.detail.sections.surface[name]=min
    const p=calculate(b,s).restPositions
    let count=0
    for(let i=0;i<p.length;i+=3){
      const movement=Math.hypot(p[i]-original[i],p[i+1]-original[i+1],p[i+2]-original[i+2])
      if(movement>1e-7){
        count++
        assert.ok(b.anchor[i+1]>.62&&Math.abs(b.anchor[i])<.27,minLabel)
      }
    }
    assert.ok(count>50,minLabel)
  }
})
test('Studio surface uses a single neckline and a continuous leg coordinate',()=>{
  const field=garmentField(b)
  assert.equal(field.length,b.anchor.length/3*2)
  let torso=0
  for(let i=0;i<b.anchor.length;i+=3){
    const x=Math.abs(b.anchor[i]),y=b.anchor[i+1],j=2*i/3
    assert.ok(Math.abs(field[j+1]-(y+.042*(x-.106)))<1e-6)
    if(x<.08&&y>1.18&&y<1.3){
      assert.ok(field[j]>0)
      torso++
    }
  }
  assert.ok(torso>10)
})

test('Shoulder corrections stay level through bilateral motion and allow independent arms',()=>{
  const s=project('asian')
  const mismatch=(j,name)=>{
    const i=3*b.jointNames.indexOf(name+'_l'),k=3*b.jointNames.indexOf(name+'_r')
    return Math.hypot(j[i]+j[k],j[i+1]-j[k+1],j[i+2]-j[k+2])
  }
  for(const pose of ['t','relaxed','reach'])for(const amount of [25,60,100]){
    const {joints}=calculate(b,{...s,pose,amount})
    for(const name of ['upperarm_out','upperarm_fwd','upperarm_bck','clavicle_out','clavicle_scap'])
      assert.ok(mismatch(joints,name)<.0005,pose+' '+name)
  }
  const one=calculate(b,{...s,pose:'a',angles:{upperarm_l:[0,-30,0]}})
  assert.ok(mismatch(one.joints,'lowerarm')>.08)
  const off=structuredClone(s)
  off.detail.balancedShoulders=0
  assert.ok(mismatch(calculate(b,{...off,pose:'t'}).joints,'upperarm_out')>.01)
  assert.ok(mismatch(calculate(b,{...s,pose:'t'}).joints,'upperarm_out')<.0005)
})

// Compare shapes at a common skeletal origin instead of registering hair.
// Sample the rear surface in mm at and below the lower neck joint.
function backProfile(body,{positions:p,joints:j}){
  const k=3*body.jointNames.indexOf('neck_01')
  const t=body.triangles
  const profile=new Float64Array(171).fill(-Infinity)
  for(let f=0;f<t.length;f+=3)for(let e=0;e<3;e++){
    const a=3*t[f+e],b=3*t[f+(e+1)%3]
    if(Math.abs(body.anchor[a])>.158||Math.abs(body.anchor[b])>.158)continue
    const lo=(j[k+1]-p[a+1])*1000,hi=(j[k+1]-p[b+1])*1000
    if(hi<=lo||lo>=171||hi<0)continue
    for(let i=Math.max(0,Math.ceil(lo));i<hi&&i<171;i++){
      const z=p[a+2]+(p[b+2]-p[a+2])*(i-lo)/(hi-lo)
      profile[i]=Math.max(profile[i],(j[k+2]-z)*1000)
    }
  }
  if(!profile.every(Number.isFinite))throw Error('Incomplete upper back cross sections')
  return {depths:Array.from(profile.filter((_,i)=>i%10===0)),peak:profile.indexOf(Math.max(...profile))}
}

import {mergeSections} from '../../src/app/section-editor.js'
test('The back slopes away from the neck before reaching its maximum depth',()=>{
  // Art direction for the obscured profile, not a general anatomical rule.
  for(const pose of ['a','relaxed','t'])for(const targets of [{},{1:85}]){
    const m=calculate(b,{...project('asian'),pose,targets})
    const {depths:d,peak}=backProfile(b,m)
    assert.ok(d[0]<45&&d[0]>25,pose+' shoulder shelf')
    assert.ok(d[4]-d[0]>17&&d[4]-d[0]<34,pose+' slope')
    assert.ok(peak>=90&&peak<=140,pose+' peak height')
    assert.ok(d[11]-d[4]>8&&d[11]-d[4]<21,pose+' curvature')
    assert.ok(d[11]>64&&d[11]<82,pose+' depth')
  }
})
test('The prior shoulder and head defaults migrate without overwriting edited values',()=>{
  const shape=project('asian').detail.sections,old=structuredClone(shape)
  delete old.surface.scapula
  old.surface.backArc=8
  old.rows[0][1]=old.rows[1][1]=-3
  assert.deepEqual(mergeSections(shape,old),shape)
  old.surface.backArc=4
  old.rows[1][1]=-4
  const next=mergeSections(shape,old)
  assert.equal(next.surface.backArc,4)
  assert.equal(next.rows[1][1],-4)
  next.surface.backArc=8
  assert.deepEqual(mergeSections(shape,next),next)
})
