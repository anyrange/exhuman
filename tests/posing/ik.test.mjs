import {addonPath} from '../../services/addon-path.mjs'
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {Quaternion,Vector3} from 'three'
import {rig} from '../../scripts/qa/shape.mjs'
import {loadBody,presets} from '../../src/body/index.js'
import {project,calculate} from '../../src/app/models.js'
import {identityKey} from '../../src/rig/schema.js'
import {boneTwist,poseDrag,mirrorRotation,pairedJoint} from '../../src/posing/ik.js'

const side=new Vector3(1,0,0)
const near=(a,b,tol=.000002)=>assert(Math.abs(a-b)<tol,a+' != '+b)
for(const engine of ['epic','momentum']){
  const epic=engine==='epic'
  const body=epic?await rig():{...await loadBody({bytes:readFileSync(addonPath('body/momentum.fmr'))}),presets}
  const leg=epic?['thigh_r','calf_r','foot_r']:['r_upleg','r_lowleg','r_foot']
  const arm=epic?['upperarm_l','lowerarm_l','hand_l']:['l_uparm','l_lowarm','l_wrist']
  function fixture(pose,chain){
    const s=project(undefined,engine)
    s.pose=pose
    const ctx={body,s}
    const ids=chain.map(id=>body.jointNames.indexOf(id))
    const frame=()=>{
      const m=ctx.model=calculate(body,s)
      const [a,b,c]=ids.map(i=>new Vector3().fromArray(m.joints,3*i))
      const q=new Quaternion().fromArray(m.rotations,4*ids[2]).normalize()
      return {a,b,c,q,u:a.distanceTo(b),l:b.distanceTo(c)}
    }
    const start=frame(),identity=identityKey(s),rest=ctx.model.restJoints.slice()
    const check=(hip=false)=>{
      const next=frame()
      near(next.u,start.u);near(next.l,start.l)
      near(next.q.angleTo(start.q),0)
      assert.deepEqual(Object.keys(s.translations),hip?[epic?'pelvis':'root']:[])
      assert.equal(identityKey(s),identity)
      assert.deepEqual(ctx.model.restJoints,rest)
      return next
    }
    return {ctx,start,check}
  }
  test(engine+' forearm twist uses the posed axis, preserves both ends and mirrors across asymmetric arms',()=>{
    const {ctx}=fixture('relaxed',arm)
    ctx.s.angles[arm[0]]=[12,7,-18]
    ctx.s.angles[arm[1]]=[6,-3,9]
    const initial=structuredClone(ctx.s.angles)
    const sample=()=>{
      const m=ctx.model=calculate(body,ctx.s)
      return [arm,arm.map(pairedJoint)].map(([,a,b])=>{
        const [i,j]=[a,b].map(name=>body.jointNames.indexOf(name))
        const start=new Vector3().fromArray(m.joints,3*i),end=new Vector3().fromArray(m.joints,3*j)
        return {start,end,axis:end.clone().sub(start).normalize(),q:new Quaternion().fromArray(m.rotations,4*j).normalize()}
      })
    }
    const before=sample()
    for(const mirror of [true,false]){
      const twist=boneTwist(ctx,arm[1],arm[2],mirror)
      for(const amount of [21,-47,35,0]){
        twist(ctx.s,amount)
        sample().forEach(({start,end,q},i)=>{
          const ref=before[i],degrees=i?(mirror?-amount:0):amount
          near(start.distanceTo(ref.start),0)
          near(end.distanceTo(ref.end),0)
          const roll=new Quaternion().setFromAxisAngle(ref.axis,degrees*Math.PI/180)
          near(q.angleTo(roll.multiply(ref.q)),0)
        })
        assert.deepEqual(ctx.s.translations,{})
      }
      assert.deepEqual(ctx.s.angles,initial)
    }
  })
  test(engine+' turning a bent thigh cannot drag the pelvis down when both feet lift',()=>{
    const {ctx,start}=fixture('squat',leg)
    const twist=boneTwist(ctx,leg[0],leg[1],true)
    twist(ctx.s,35)
    const m=calculate(body,ctx.s)
    for(const [i,point] of [start.a,start.b].entries())
      near(new Vector3().fromArray(m.joints,body.jointNames.indexOf(leg[i])*3).distanceTo(point),0)
    twist(ctx.s,0)
    assert.equal(ctx.s.poseGround,undefined)
  })
  test(engine+' knee drags bend both segments in profile with stable bone lengths',()=>{
    for(const pose of epic?['asianFitted','study','relaxed','squat','stride']:['relaxed','squat']){
      const {ctx,start,check}=fixture(pose,leg)
      const drag=poseDrag(ctx,leg[1],side)
      for(const dz of [.015,.05,.13,.25,.09]){
        drag(ctx.s,new Vector3(0,0,dz))
        const next=check()
        near(next.b.x,start.b.x)
        assert(next.b.z>start.b.z)
        assert(ctx.s.angles[leg[0]]&&ctx.s.angles[leg[1]])
      }
      drag(ctx.s,new Vector3())
      assert.deepEqual(ctx.s.angles,{})
    }
  })
  test(engine+' hands and feet reach and clamp without stretching',()=>{
    for(const chain of [arm,leg]){
      const {ctx,start,check}=fixture('relaxed',chain)
      const drag=poseDrag(ctx,chain[2],side)
      const delta=new Vector3(0,.09,.10)
      drag(ctx.s,delta)
      near(check().c.distanceTo(start.c.clone().add(delta)),0,.0003)
      drag(ctx.s,new Vector3(0,0,4))
      const limit=check()
      near(limit.c.distanceTo(limit.a),limit.u+limit.l)
      near(limit.c.x,start.c.x)
    }
  })
  test(engine+' repeated elbow gestures preserve length and stay on a tilted plane',()=>{
    const {ctx,check}=fixture('relaxed',arm)
    const normal=new Vector3(.3,.2,.9).normalize()
    for(const distance of [.04,-.02,.06]){
      const before=check()
      poseDrag(ctx,arm[1],normal,{fixed:true})(ctx.s,new Vector3(distance,0,0).projectOnPlane(normal))
      const delta=check().b.sub(before.b)
      near(delta.dot(normal),0)
      assert(delta.length()>.005)
    }
  })
  test(engine+' lifting a knee carries the foot forward and leaves the pelvis and supporting leg alone',()=>{
    for(const pose of epic?['asianFitted','relaxed','squat']:['relaxed','contrapposto','squat']){
      for(const mirror of [true,false]){
        const {ctx,start,check}=fixture(pose,leg)
        const other=()=>leg.map(id=>new Vector3().fromArray(ctx.model.joints,3*body.jointNames.indexOf(pairedJoint(id))))
        const initial=other()
        ctx.poseMirror=true
        const eye=new Vector3(.08,.35,4)
        const drag=poseDrag(ctx,leg[1],new Vector3(0,0,-1),{eye,mirror})
        let prev=start
        for(const dy of [.008,.018,.03,.075,.135]){
          drag(ctx.s,new Vector3(0,dy,0))
          const next=check()
          near(next.a.distanceTo(start.a),0)
          assert(next.b.y>prev.b.y)
          if(dy>.03){
            assert(next.c.y>start.c.y+dy*.7)
            assert(next.b.z>start.b.z)
            const delta=next.b.clone().sub(start.b)
            const onScreen=delta.clone().addScaledVector(eye,-delta.z/eye.z).divideScalar(1-delta.z/eye.z)
            near(onScreen.y,dy)
            near(onScreen.x,0)
          }
          if(mirror)assert(other()[1].y>initial[1].y)
          else other().forEach((p,i)=>near(p.distanceTo(initial[i]),0))
          prev=next
        }
        drag(ctx.s,new Vector3())
        assert.deepEqual(ctx.s.angles,{})
        assert.equal(ctx.s.poseGround,undefined)
        near(check().b.distanceTo(start.b),0)
      }
    }
  })
  test(engine+' front, back, profile and vertical grip lift even from a near-straight stance',()=>{
    for(const n of [new Vector3(0,0,1),new Vector3(0,0,-1),side,null]){
      const {ctx,start,check}=fixture('relaxed',leg)
      ctx.poseMirror=true
      poseDrag(ctx,leg[1],n)(ctx.s,new Vector3(0,.12,0))
      const next=check()
      assert(next.b.y-start.b.y>.08&&next.b.z-start.b.z>.15)
      near(next.a.distanceTo(start.a),0)
      const before=next.b.clone()
      poseDrag(ctx,leg[1],n)(ctx.s,new Vector3(0,-.05,0))
      assert(check().b.y<before.y-.005)
    }
  })
  test(engine+' an elevated view does not reverse a knee lift or lose the next small drag',()=>{
    for(const elevation of [0,15,30]){
      const {ctx,start,check}=fixture(epic?'asianFitted':'relaxed',leg)
      const a=elevation*Math.PI/180
      const view=new Vector3(0,Math.sin(a),Math.cos(a))
      const up=new Vector3(0,view.z,-view.y)
      const move=d=>poseDrag(ctx,leg[1],view,{eye:view.clone().multiplyScalar(4)})(ctx.s,up.clone().multiplyScalar(d))
      move(elevation?.12:.012)
      const raised=check()
      assert(raised.b.z>start.b.z+.03)
      assert(raised.b.y>start.b.y)
      move(-.006)
      const lowered=check()
      assert(lowered.b.y<raised.b.y)
      // At full extension the floor can push the sole up by a fraction of a millimetre.
      near(lowered.a.distanceTo(start.a),0,.0003)
    }
  })
  test(engine+' chest drags share the bend without pulling the legs',()=>{
    const {ctx,start,check}=fixture('relaxed',leg)
    const id=epic?'spine_05':'c_spine3'
    const point=()=>new Vector3().fromArray(ctx.model.joints,3*body.jointNames.indexOf(id))
    const before=point()
    poseDrag(ctx,id,side)(ctx.s,new Vector3(0,0,.08))
    near(check().c.distanceTo(start.c),0)
    assert(point().z>before.z+.04)
    assert(Object.keys(ctx.s.angles).length>=2)
    assert(Object.keys(ctx.s.angles).every(k=>k.includes('spine')))
  })
  test(engine+' hip movement preserves pelvic width and the support leg',()=>{
    for(const paired of [false,true]){
      const {ctx,start,check}=fixture(epic?'asianFitted':'relaxed',leg)
      ctx.poseMirror=paired
      const other=()=>leg.map(k=>new Vector3().fromArray(ctx.model.joints,body.jointNames.indexOf(pairedJoint(k))*3))
      const before=other()
      const drag=poseDrag(ctx,leg[0],side)
      drag(ctx.s,new Vector3(0,-.04,.06))
      const next=check(true),after=other()
      near(next.a.distanceTo(after[0]),start.a.distanceTo(before[0]))
      near(next.c.distanceTo(start.c),0,.001)
      near(after[2].distanceTo(before[2]),0,.001)
      assert(next.a.z-start.a.z>.04)
      near(after[0].z-before[0].z,paired?.06:0)
      if(!paired)near(after[1].distanceTo(before[1]),0,.001)
      drag(ctx.s,new Vector3(0,0,0))
      assert.deepEqual(ctx.s.angles,{})
      assert.deepEqual(ctx.s.translations,{})
    }
  })
  test(engine+' hip rotation reflects across the midline on all axes',()=>{
    const {ctx}=fixture(epic?'asianFitted':'relaxed',leg)
    const rotation=[8,13,15]
    mirrorRotation(ctx,leg[0],rotation)
    ctx.s.angles[leg[0]]=rotation
    const model=calculate(body,ctx.s)
    const point=id=>new Vector3().fromArray(model.joints,3*body.jointNames.indexOf(id))
    for(const k of leg){
      const l=point(pairedJoint(k)),r=point(k)
      near(l.distanceTo(r.setX(-r.x)),0,.0001)
    }
  })
  if(epic)test('mirroring solves both legs in world space',()=>{
    const {ctx,check}=fixture('asianFitted',leg)
    ctx.poseMirror=true
    poseDrag(ctx,leg[1],side)(ctx.s,new Vector3(0,0,.09))
    const right=check().b
    const left=new Vector3().fromArray(ctx.model.joints,body.jointNames.indexOf('calf_l')*3)
    near(left.distanceTo(right.setX(-right.x)),0)
  })
}
