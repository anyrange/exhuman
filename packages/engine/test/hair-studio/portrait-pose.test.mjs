import test from 'node:test'
import assert from 'node:assert/strict'
import {Quaternion,Vector3} from 'three'
import {N,stride} from '../../src/hair-studio/curves.js'
import {buildFrames} from '../../src/hair-studio/locks/frames.js'
import {buildCards} from '../../src/hair-studio/locks/cards.js'
import {bakeOptics} from '../../src/hair-studio/locks/optics.js'
import {hybridHair} from '../../src/hair-studio/locks/render.js'
import {bakePortraitPose,validatePortraitPose,portraitPoseGLSL,portraitPoseHLSL} from '../../src/hair-studio/locks/portrait-pose.js'

function fixture(locks=1,members=1){
  const count=locks*members,ids=new Uint16Array(count),out=new Float32Array(count*stride)
  const groups=Array.from({length:locks},()=>[])
  for(let i=0;i<count;i++){
    const l=ids[i]=i%locks
    groups[l].push(i)
    for(let j=0;j<N;j++){
      const w=.0007*Math.floor(i/locks),a=j*1.1
      const x=l===1?.012*Math.cos(a):0,z=l===1?.012*Math.sin(a):0
      out.set([.05*l+x+w,1.7-j*.012,.1+z],i*stride+j*3)
    }
  }
  const fibers={ids,out,holds:new Float32Array(locks).fill(.4),zones:new Uint8Array(locks),
    keys:Uint32Array.from(ids,(_,i)=>i)}
  const clusters={groups,representatives:groups.map(g=>g[0])}
  return {fibers,clusters,frames:buildFrames(fibers,clusters)}
}
const vector=(a,i)=>new Vector3().fromArray(a,i)
function near(a,b,epsilon=1e-6){assert.ok(Math.abs(a-b)<epsilon,a+' differs from '+b)}

// Independent native-style reference decoder. Fetch actual row coordinates
// and rotate canonical axes with Three instead of duplicating shader math.
function decode(pose,s,time){
  const {index,data,width,stride,keys,loop,origin,step}=pose
  function read(key){
    const sample=(index[s]>>>1)+(index[s]&1)*stride*key
    const x=2*(sample&2047),y=sample>>>11
    assert.ok(x+1<width&&y<pose.height)
    const i=4*(x+y*width)
    const p=new Vector3(...origin.map((a,j)=>a+step[j]*data[i+j]))
    const q=new Quaternion(...Array.from(data.subarray(i+4,i+8),v=>2*v/65535-1)).normalize()
    return {p,q,fan:(data[i+3]&255)*.4/255,slip:((data[i+3]>>>8)-128)*.45/127}
  }
  const at=loop?((time%keys)+keys)%keys:Math.max(0,Math.min(time,keys-1))
  const k=Math.floor(at),f=(index[s]&1)?at-k:0,a=read(k),b=read((k+1)%keys)
  const p=a.p.lerp(b.p,f),sign=a.q.dot(b.q)<0?-1:1
  const q=new Quaternion(...a.q.toArray().map((v,i)=>v*(1-f)+sign*b.q.toArray()[i]*f)).normalize()
  const [n,bin,t]=[[1,0,0],[0,1,0],[0,0,1]].map(axis=>new Vector3(...axis).applyQuaternion(q))
  const fan=a.fan+(b.fan-a.fan)*f,slip=a.slip+(b.slip-a.slip)*f
  return {p,n,bin,t,fan,slip,q,axis:n.clone().multiplyScalar(1+fan).addScaledVector(t,slip)}
}

test('packed playback matches the editor palette for straight locks, ringlets, braids, shear and spread',()=>{
  const {frames,fibers,clusters}=fixture(3,12)
  frames.kinds[2]='braid'
  assert.deepEqual(frames.kinds,['straight','curl','braid'])
  const rig={frames,parent:Uint16Array.of(0,1,2),parentCount:3}
  const cards=buildCards(fibers,clusters,frames,{size:128,vertexBudget:256})
  const optics=bakeOptics(fibers,clusters,frames)
  const view=hybridHair({rig,cards,optics,fiberLocks:fibers.ids},fibers)
  try{
    const motion=[],fan=[]
    for(const scale of [0,1,-.5]){
      const delta=new Float32Array(3*N*4),spread=new Uint8Array(3*N)
      for(let i=0;i<3*N;i++){
        const t=Math.max(0,i%N-4)/(N-5)
        delta.set([.065*scale*t*t,.01*t*scale,-.03*t**3*scale,scale*t*3.5],4*i)
        spread[i]=Math.round(255*t*scale**2)
      }
      motion.push(delta);fan.push(spread)
    }
    const before=structuredClone({frames,motion,fan})
    const pose=bakePortraitPose(frames,{motion,fan,loop:true,fps:29.97,clipName:'Orbit'})
    assert.deepEqual({frames,motion,fan},before)
    assert.equal(validatePortraitPose(pose),true)
    assert.equal(pose.keys,3);assert.equal(pose.fps,29.97);assert.equal(pose.clipName,'Orbit')
    assert.equal(pose.index.length,3*N)
    assert.ok(!('motion' in pose)&&!('fan' in pose)&&!('frames' in pose))
    const data=view.mesh.children[0].material.uniforms.framesMap.value.image.data
    for(let k=0;k<motion.length;k++){
      view.applyMotion(motion[k],fan[k])
      for(let s=0;s<3*N;s++){
        const {p,n,bin,t,axis,slip}=decode(pose,s,k)
        near(p.distanceTo(vector(view.frames.centers,3*s)),0,5e-6)
        near(n.distanceTo(vector(view.frames.normals,3*s)),0,8e-5)
        near(bin.distanceTo(vector(data,s*12+4)),0,8e-5)
        near(t.distanceTo(vector(data,s*12+8)),0,8e-5)
        near(axis.distanceTo(vector(data,s*12)),0,.0019)
        if(s>=N||s===0)assert.equal(slip,0)
      }
    }
    assert.ok(Math.abs(decode(pose,N-1,1).slip)>.01)
    assert.equal(decode(pose,N-1,1).fan,.4)
  }finally{view.dispose()}
})

test('constant stations occupy one sample even with nonzero offsets; roll, fan and adjacent bends can move a pinned center',()=>{
  const {frames}=fixture(),base=new Float32Array(N*4)
  base[4*12]=.003
  const delta=base.slice()
  delta[4*9+3]=.85
  delta[4*(N-1)]=.012
  const fan=[new Uint8Array(N),new Uint8Array(N)]
  fan[1][7]=255
  const pose=bakePortraitPose(frames,{motion:[base,delta],fan})
  assert.equal(pose.fixed,N-4)
  assert.equal(pose.stride,4)
  assert.equal(pose.samples,N+4)
  assert.equal(pose.data.byteLength,16*pose.samples)
  for(let s=0;s<N;s++)assert.equal(pose.index[s]&1,+[7,9,N-2,N-1].includes(s))
  assert.deepEqual(decode(pose,0,0),decode(pose,0,.6))
  near(decode(pose,12,1).p.x,.003)
  near(decode(pose,7,.5).fan,.2)
  const pinned=bakePortraitPose(frames,{motion:Array(100).fill(base)})
  assert.equal(pinned.stride,0)
  assert.equal(pinned.samples,N)
  assert.equal(pinned.data.byteLength,16*N)
  assert.equal(validatePortraitPose(pinned),true)
})

test('shortest normalized interpolation, clamped ends and distinct looping keys',()=>{
  const {frames}=fixture()
  const motion=[.99,-.99].map((v,i)=>{
    const delta=new Float32Array(4*N)
    for(let s=0;s<N;s++)delta.set([.03*i,0,0,v*Math.PI],4*s)
    return delta
  })
  const pose=bakePortraitPose(frames,{motion,loop:true})
  // q and -q represent the same frame. Force the neighboring samples to
  // disagree in sign so a naive lerp would pass through the long arc.
  const q0=decode(pose,15,0).q
  if(q0.dot(decode(pose,15,1).q)>0){
    const off=8*((pose.index[15]>>>1)+pose.stride)+4
    for(let i=off;i<off+4;i++)pose.data[i]=65535-pose.data[i]
  }
  assert.ok(q0.dot(decode(pose,15,1).q)<-.99)
  assert.equal(validatePortraitPose(pose),true)
  const mid=decode(pose,15,.5)
  near(mid.p.x,.015)
  near(mid.n.dot(vector(frames.normals,45)),-1)
  near(mid.bin.cross(mid.t).dot(mid.n),1)
  for(const key of [1.5,2.5,-.5])near(decode(pose,15,key).p.distanceTo(mid.p),0)
  near(decode(pose,15,2).p.x,0)
  pose.loop=false
  near(decode(pose,15,-1).p.x,0)
  near(decode(pose,15,1.5).p.x,.03)
  assert.match(portraitPoseGLSL,/dot\(q,q1\)<0\.0\?-q1:q1/)
  assert.match(portraitPoseHLSL,/transpose\(float3x3\(n,b,t\)\)/)
  assert.doesNotMatch(portraitPoseHLSL,/\b(?:vec\d|uvec\d|mat3|mix|texelFetch)\b/)
})

test('per-axis bounds include displaced centers, flat coordinates and row transitions',()=>{
  const {frames}=fixture()
  const motion=Array.from({length:91},(_,k)=>{
    const delta=new Float32Array(N*4)
    for(let j=0;j<N;j++)delta[j*4]=k*.05-2
    return delta
  })
  const pose=bakePortraitPose(frames,{motion})
  assert.ok(pose.height>1&&pose.width===4096)
  assert.ok(pose.data.byteLength-pose.samples*16<32768)
  assert.ok(pose.step.every(v=>v>0&&Number.isFinite(v)))
  assert.equal(validatePortraitPose(pose),true)
  assert.deepEqual(bakePortraitPose(frames,{motion}),pose)
  for(let k=0;k<91;k++)for(let s=0;s<N;s++){
    const {p}=decode(pose,s,k)
    near(p.x,k*.05-2,.000035)
    near(p.z,.1)
  }
})

test('reject malformed keys, non-finite frames, impossible texture sizes and invalid native buffers',()=>{
  const {frames}=fixture(),zero=new Float32Array(N*4),motion=[zero]
  for(const opts of [{},{motion:[]},{motion:[zero.subarray(1)]},{motion:[new Float64Array(N*4)]},
    {motion,fps:NaN},{motion,fps:0},{motion,loop:1},{motion,clipName:{}},
    {motion,fan:[]},{motion,fan:[new Uint8Array(N-1)]},{motion,fan:[zero]}])
    assert.throws(()=>bakePortraitPose(frames,opts))
  assert.throws(()=>bakePortraitPose(frames,{motion:[zero.slice().fill(Infinity)]}))
  assert.throws(()=>bakePortraitPose({...frames,twist:new Float32Array(N).fill(NaN)},{motion}))
  const many=fixture(16),long=Array(22000).fill(new Float32Array(16*N*4).fill(.012))
  long[0]=new Float32Array(16*N*4)
  assert.throws(()=>bakePortraitPose(many.frames,{motion:long}),/4096/)
  const pose=bakePortraitPose(frames,{motion})
  for(const bad of [{width:1},{height:4097},{origin:[0,0,NaN]},{step:[1e38,1,1]},{step:[0,1,1]},
    {keys:0},{fixed:-1},{stride:-1},{samples:-1},{locks:4097},{data:pose.data.subarray(1)},
    {index:pose.index.slice().fill(0)},{index:pose.index.slice().fill(0xffffffff)},
    {data:pose.data.slice().fill(0,3,4)},{data:pose.data.slice().fill(32768,4,8)}])
    assert.throws(()=>validatePortraitPose({...pose,...bad}))
})
