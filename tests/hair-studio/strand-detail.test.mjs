import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import {settings,guides,N,stride,validateGroom} from '../../src/hair-studio/curves.js'
import {strands} from '../../src/hair-studio/render.js'
import {fractions} from '../../src/hair-studio/strand-spans.js'
import {paintRoots} from '../../src/hair-studio/brush.js'
import {motionSettings} from '../../src/motion/preview-rest-settings.js'
import {bakeStrandLight} from '../../src/hair-studio/strand-light.js'

function fixture({authored=false,trim=false}={}){
  const groom={...settings('bob'),density:3,renderMode:'strands',strandDetail:true,
    rootColor:'#261707',rootLength:18,rootFeather:23,strandDepth:80}
  const out=new Float32Array(3*stride)
  const fibers={out,ids:Uint16Array.of(0,1,2),shade:Float32Array.of(.88,1.1,.92)}
  if(trim)fibers.times=new Float32Array(3*N)
  if(authored)fibers.widths=new Uint8Array(3*N).fill(200)
  for(let i=0;i<3;i++)for(let j=0;j<N;j++){
    out.set([.16,1.71-.006*j,.04*(1-i)],i*stride+j*3)
    if(trim)fibers.times[i*N+j]=.5*j
  }
  const view=strands({anchors:authored,wispStart:2},{out},groom,null,fibers)
  const look={groom,hairColor:'#cea673',shade:'studio'}
  view.update(look)
  const {mesh,motion}=view
  return {view,mesh,look,motion,u:mesh.material.uniforms}
}

test('root lengths are relative per guide and finish edits do not invalidate physics',()=>{
  const legacy=settings('waves')
  const groom={...legacy,strandDetail:true,rootLength:28,rootColor:'#ab4311',rootFeather:2,strandDepth:70,strandChroma:91,tipFullness:92,rootFade:12}
  paintRoots(groom,[[1,1],[4,.5]],24)
  const first=groom.rootOffsets
  assert.equal(first[1],24)
  assert.equal(first[4],12)
  paintRoots(groom,[[4,.75]],-8)
  assert.equal(groom.rootOffsets[4],-3)
  assert.equal(first[4],12)
  validateGroom(groom,false)
  assert.deepEqual(motionSettings(groom),motionSettings(legacy))
  for(const values of [{rootLength:121},{rootLength:-1},{rootFeather:0},{rootFeather:81},{rootFade:-1},{rootFade:25},{rootFade:NaN},
    {rootColor:'#12f'},{strandDetail:1},{strandDepth:NaN},{strandChroma:NaN},{strandChroma:-1},{strandChroma:101},{rootOffsets:{}},{rootOffsets:[2]},
    {tipFullness:101},{tipFullness:-1},{tipFullness:NaN},{rootOffsets:new Array(guides)},{rootOffsets:Array(guides).fill(-121)}])
    assert.throws(()=>validateGroom({...groom,...values},false))
  paintRoots(groom,[[4,1],[1,1]],0)
  assert.equal(groom.rootOffsets,undefined)
})

test('detailed draws share knots and preserve trim times and authored widths',()=>{
  for(const opts of [{},{trim:true},{authored:true},{trim:true,authored:true}]){
    const {view,u,mesh}=fixture(opts)
    try{
      const n=3*(N-1)
      assert.equal(mesh.geometry.instanceCount,n)
      assert.equal(mesh.geometry.index.count,6)
      const spans=u.orderedSpans.value.image.data.slice(0,n)
      assert.equal(new Set(spans).size,n)
      assert.ok(spans.every(id=>(id&63)===fractions))
      assert.equal(spans[0]>>10,2*N)
      assert.ok(spans.every(id=>((id>>10)%N)<N-1))
      const lengths=u.fiberPath.value.image.data
      for(let i=0;i<3;i++)for(let j=0;j<N;j++)
        assert.ok(Math.abs(lengths[(i*N+j)*4+3]-.006*j)<1e-6)
      const mapping=u.fiberShape.value?.image.data
      if(opts.authored||opts.trim){
        assert.equal(mapping[2*(N+3)],opts.trim?1.5:3)
        assert.equal(mapping[1],opts.authored?Math.fround(200/255):1)
      }else assert.equal(mapping,undefined)
      assert.ok(u.extinction.value.image.data.some(Boolean))
    }finally{view.dispose()}
  }
})

test('the baked light field keeps mass, sky depth and the signed tilt of the outer locks separate',()=>{
  const w=13,h=13,l=13,center=6*(1+w+w*h)
  const data=new Float32Array(w*h*l)
  const field={data,w,h,l,ox:-.03,oy:1.61,oz:-.02,scale:200}
  const empty=bakeStrandLight(field)
  for(let i=0;i<data.length;i++)assert.deepEqual([...empty.subarray(i*4,i*4+4)],[0,0,128,128])
  data[center]=.25
  data[center-1]=.1
  data[center+w*h]=.12
  const first=bakeStrandLight(field)
  assert.equal(first[center*4],32)
  assert.ok(first[center*4+1]>0)
  assert.ok(first[center*4+2]>128)
  assert.ok(first[center*4+3]<128)
  data[center+w]=.86
  data[center+2*w]=5
  const shaded=bakeStrandLight(field)
  assert.ok(shaded[center*4+1]>first[center*4+1])
  assert.equal(shaded[center*4+2],first[center*4+2])
  assert.equal(shaded[center*4+3],first[center*4+3])
  for(let i=0;i<data.length;i++)assert.equal(shaded[4*i],Math.min(255,Math.round(data[i]*128)))
})

test('light and color edits leave rest data, motion, order and the lighting bake intact',()=>{
  const {look,view,mesh,motion,u}=fixture()
  try{
    const {groom}=look
    const grid=u.extinction.value,order=u.orderedSpans.value
    const versions=[grid.version,order.version,motion.version,u.fiberPath.value.version]
    assert.equal(grid.format,T.RGBAFormat)
    assert.equal(mesh.material.lights,true)
    assert.deepEqual(u.chromaResponse.value.toArray(),[0,1])
    assert.equal(u.tipFullness.value,0)
    assert.equal(u.rootFade.value,0)
    look.exposure=2
    look.lightAngle=-42
    groom.strandChroma=73
    groom.tipFullness=85
    groom.rootFade=12
    groom.strandDepth=0
    view.update(look)
    assert.deepEqual(u.chromaResponse.value.toArray(),[.73,.25])
    assert.equal(u.tipFullness.value,.85)
    assert.equal(u.rootFade.value,.012)
    assert.equal(u.shadowDepth.value,0)
    view.update({...look,shade:'clay'})
    assert.equal(u.chromaResponse.value.x,0)
    assert.equal(u.extinction.value,grid)
    assert.equal(u.orderedSpans.value,order)
    assert.deepEqual([grid.version,order.version,motion.version,u.fiberPath.value.version],versions)
    view.update({...look,groom:{...groom,strandDetail:false}})
    assert.equal(mesh.material.lights,false)
    view.update(look)
    assert.equal(mesh.material.lights,true)
  }finally{view.dispose()}
})

test('painting, switching modes and resuming reuse the fitted fibers and live motion',()=>{
  for(const authored of [true,false]){
    const {view,mesh,u,motion,look}=fixture({authored})
    try{
      const {groom}=look,first=mesh.geometry,positions=view.fibers.out.slice()
      const rootMap=u.rootLengths.value
      const versions=[u.fiberInfo.value.version,u.fiberPath.value.version,rootMap.version]
      motion.image.data[4]=.037
      motion.needsUpdate=true
      paintRoots(groom,[[0,1]],-50)
      paintRoots(groom,[[1,1]],117)
      view.update(look)
      assert.deepEqual([...rootMap.image.data.slice(0,3)],[0,Math.fround(.12),Math.fround(.018)])
      view.update(look)
      assert.equal(rootMap.version,versions[2]+1)
      assert.equal(u.fiberInfo.value.version,versions[0])
      assert.equal(u.fiberPath.value.version,versions[1])
      assert.equal(mesh.geometry,first)
      let disposed=0
      for(const uniform of [u.fiberInfo,u.fiberPath,u.extinction,u.orderedSpans,u.rootLengths])
        uniform.value.addEventListener('dispose',()=>disposed++)
      view.update({...look,groom:{...groom,strandDetail:false}})
      assert.equal(disposed,5)
      assert.equal(u.rootLengths.value,null)
      assert.equal(!!mesh.geometry.isInstancedBufferGeometry,authored)
      view.suspend()
      groom.edits.push({op:'Tint',t:.1,delta:[0,0,0],hits:[[1,.875]]})
      view.update({...look,shade:'clay'})
      assert.equal(u.rootLengths.value,null)
      view.resume()
      assert.equal(u.rootLengths.value.image.data[0],0)
      assert.equal(u.fiberInfo.value.image.data[6],.875)
      assert.ok(u.tint.value.equals(u.rootDye.value)&&u.tint.value.equals(u.accent.value))
      assert.deepEqual(positions,view.fibers.out)
      assert.equal(view.motion,motion)
      assert.equal(motion.image.data[4],Math.fround(.037))
    }finally{view.dispose()}
  }
})

test('the near and wide orders never cross a strand boundary and restore after a thumbnail',()=>{
  const {view,mesh,look,u}=fixture()
  const camera=new T.OrthographicCamera(-1,1,1,-1,.01,10)
  const draw=height=>mesh.onBeforeRender({getCurrentViewport:v=>v.set(0,0,height,height)},null,camera)
  try{
    view.update(look,true)
    draw(100)
    const map=u.orderedSpans.value,n=mesh.geometry.instanceCount
    assert.ok(n<3*(N-1))
    const wide=map.image.data.slice(0,n)
    assert.ok(wide.some(x=>(x&63)===3*fractions))
    for(const x of wide){
      const start=(x>>10)%N
      assert.ok(start+(x&63)/fractions<N)
    }
    assert.throws(()=>view.withPortraitOrder(camera,view.motion.image.data,()=>{
      assert.equal(mesh.geometry.instanceCount,3*(N-1))
      assert.notEqual(u.orderedSpans.value,map)
      throw Error('cancel')
    }),/cancel/)
    assert.equal(u.orderedSpans.value,map)
    assert.deepEqual(map.image.data.slice(0,n),wide)
    assert.equal(mesh.geometry.instanceCount,n)
    const version=map.version
    draw(100)
    assert.equal(map.version,version)
    draw(3800)
    assert.equal(mesh.geometry.instanceCount,3*(N-1))
  }finally{view.dispose()}
})

function decodedSpans(view){
  const {mesh}=view
  const codes=mesh.material.uniforms.orderedSpans.value.image.data.subarray(0,mesh.geometry.instanceCount)
  return Array.from(codes,c=>{
    const knot=c>>>10,start=(c>>>6)&15
    return {knot,start,end:start+(c&63)}
  })
}

test('adaptive endpoints cover every chord once, including atlas row boundaries and tips',()=>{
  const count=83,out=new Float32Array(count*stride)
  const ids=Uint16Array.from({length:count},(_,i)=>i),shade=new Float32Array(count).fill(1)
  const times=new Float32Array(count*N),widths=new Uint8Array(count*N)
  for(let i=0;i<count;i++)for(let j=0;j<N;j++){
    const p=i*N+j
    out.set([i<8?.017*Math.sin(1.1*j):.0004*i,1.716-.007*j,.009*Math.sin((i<8?1.7:.06)*j)],3*p)
    times[p]=j<23?.5*j:11.0005
    widths[p]=255-j
  }
  const groom={...settings('bob'),density:count,renderMode:'strands',strandDetail:true}
  const view=strands({anchors:true,wispStart:count},{out},groom,null,{out,ids,shade,times,widths})
  try{
    const seen=new Uint16Array(count*N),parts=new Uint8Array(count*N)
    const spans=decodedSpans(view)
    assert.ok(spans.length<=count*(N-1)*3)
    assert.ok(spans.length>1024)
    for(const {knot,start,end} of spans){
      assert.ok(knot>=0&&knot<count*N&&knot%N<N-1)
      assert.ok(start<end&&end<=fractions)
      const range=(1<<end)-(1<<start)
      assert.equal(seen[knot]&range,0)
      seen[knot]|=range;parts[knot]++
    }
    assert.ok(parts.some(n=>n>=4))
    assert.ok(parts.some(n=>n===1))
    const shape=view.mesh.material.uniforms.fiberShape.value.image.data
    for(let p=0;p<count*N;p++){
      assert.equal(seen[p],p%N===N-1?0:(1<<fractions)-1)
      assert.equal(shape[2*p],times[p])
      assert.equal(shape[2*p+1],Math.fround(widths[p]/255))
    }
  }finally{view.dispose()}
})

test('detailed sort tracks the curved endpoint midpoint, fractional motion and compact clip offsets',()=>{
  const count=12,out=new Float32Array(count*stride),times=new Float32Array(count*N)
  const ids=Uint16Array.from({length:count},(_,i)=>i),shade=new Float32Array(count).fill(1)
  for(let i=0;i<count;i++)for(let j=0;j<N;j++){
    const p=i*N+j
    out.set([i*.002,1.71-j*.009,.014*Math.sin(i*.33+j*.86)],p*3)
    times[p]=.5*j
  }
  const groom={...settings('bob'),density:count,strandDetail:true}
  const view=strands({wispStart:count},{out},groom,null,{out,ids,shade,times})
  const camera=new T.OrthographicCamera(-.1,.1,.1,-.1,.01,10)
  const draw=()=>view.mesh.onBeforeRender({getCurrentViewport:v=>v.set(0,0,640,900)},null,camera)
  const dense=new Uint8Array(4096).fill(128),compact=dense.slice(),slots=new Uint32Array(count*N)
  for(let p=0,id=0;p<count*N;p++){
    view.motion.image.data[4*p+2]=.006*Math.sin(p*.43)
    if(p%3!==0)continue
    slots[p]=++id
    dense[4*p+2]=compact[4*(id-1)+2]=128+(p%5-2)*4
  }
  view.motion.needsUpdate=true
  function z(p,t,clip){
    const k=3*p,b=k+3,prev=p%N===0?k:k-3,next=p%N===N-2?b:b+3
    const length=(i,j)=>Math.hypot(out[i]-out[j],out[i+1]-out[j+1],out[i+2]-out[j+2])
    const l=length(k,b),d=out[b+2]-out[k+2]
    const m=l*(out[b+2]-out[prev+2])/length(b,prev)-d
    const n=d-l*(out[next+2]-out[k+2])/length(next,k)
    const time=times[p]*(1-t)+times[p+1]*t,a=Math.floor(time),r=time-a
    const g=ids[Math.floor(p/N)]*N+a
    const move=view.motion.image.data[4*g+2]*(1-r)+view.motion.image.data[4*(g+1)+2]*r
    const push=clip?.001*((1-t)*dense[4*p+2]+t*dense[4*(p+1)+2]-128):0
    return out[k+2]+t*d+t*(1-t)*(m*(1-t)+n*t)+move+push
  }
  function check(clip){
    draw()
    const spans=decodedSpans(view)
    let max=-Infinity
    for(const {knot,start,end} of spans){
      const mid=.5*(z(knot,start/fractions,clip)+z(knot,end/fractions,clip))
      // Equal-depth bins may differ by 0.5 mm, plus displacement quantization.
      assert.ok(mid>=max-.000525)
      max=Math.max(max,mid)
    }
    return spans
  }
  try{
    const neutral=check(false)
    view.useContact(dense)
    const displaced=check(true)
    assert.notDeepEqual(displaced,neutral)
    view.useContact(compact,slots)
    assert.deepEqual(check(true),displaced)
    view.useContact()
    assert.deepEqual(check(false),neutral)
  }finally{view.dispose()}
})

test('a high-curvature groom stays inside the original triangle budget',()=>{
  const count=47,out=new Float32Array(count*stride)
  const ids=Uint16Array.from({length:count},(_,i)=>i),shade=new Float32Array(count).fill(1)
  for(let i=0;i<count;i++)for(let j=0;j<N;j++){
    out.set([.024*Math.sin(j*1.8+i),1.72-.004*j,.021*Math.cos(j*1.8+i)],3*(i*N+j))
  }
  const groom={...settings('bob'),density:count,strandDetail:true}
  const view=strands({wispStart:count},{out},groom,null,{out,ids,shade})
  try{
    assert.equal(view.mesh.geometry.instanceCount,count*(N-1)*3)
    const u=view.mesh.material.uniforms
    const near=u.orderedSpans.value
    let disposed=0
    near.addEventListener('dispose',()=>disposed++)
    view.update({groom,hairColor:'#fedcba'},true)
    const camera=new T.OrthographicCamera(-1,1,1,-1,.01,10)
    view.mesh.onBeforeRender({getCurrentViewport:v=>v.set(0,0,100,100)},null,camera)
    const far=u.orderedSpans.value
    assert.notEqual(near,far)
    far.addEventListener('dispose',()=>disposed++)
    view.suspend()
    assert.equal(disposed,2)
    assert.equal(u.orderedSpans.value,null)
  }finally{view.dispose()}
})
