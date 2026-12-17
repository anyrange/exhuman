import test from 'node:test'
import assert from 'node:assert/strict'
import {buildCards} from '../../src/hair-studio/locks/cards.js'
import {N,stride} from '../../src/hair-studio/curves.js'

function fixture(locks=1,members=8,shape='straight'){
  const n=locks*members
  const input={ids:new Uint16Array(n),out:new Float32Array(n*stride),keys:Uint32Array.from({length:n},(_,i)=>i+10)}
  const buffer=()=>new Float32Array(locks*stride)
  const frames={centers:buffer(),normals:buffer(),tangents:buffer(),binormals:buffer(),kinds:new Array(locks).fill(shape)}
  const clusters={groups:[],parent:new Uint16Array(locks),seams:new Uint16Array(locks)}
  for(let i=0;i<locks;i++){
    clusters.groups.push(Array.from({length:members},(_,j)=>i*members+j))
    clusters.parent[i]=i>>2
    clusters.seams[i]=i%2
    for(let j=0;j<N;j++){
      const u=(j/(N-1))**1.3
      const q=i*stride+j*3
      const wave=shape==='wave'?.02*Math.sin(u*15):0
      const center=[i*.002+wave,1.68-u*.26,.08]
      frames.centers.set(center,q)
      frames.normals[q]=1;frames.tangents[q+1]=-1;frames.binormals[q+2]=1
      for(let m=0;m<members;m++){
        const id=i*members+m,angle=m*2*Math.PI/members
        const width=shape==='split'?(m%2?-.008:.008):members===1?0:.007*Math.cos(angle)
        const depth=shape==='curl'?.007*Math.sin(angle):shape==='wave'?.003*Math.sin(angle):0
        input.ids[id]=i
        input.out.set([center[0]+width,center[1],center[2]+depth],id*stride+j*3)
      }
    }
  }
  return {input,clusters,frames}
}

function build({input,clusters,frames},options={}){
  return buildCards(input,clusters,frames,{size:128,...options})
}

function assertMesh(mesh,budget){
  const {positions,uv,lockIds,indices,cards,stations}=mesh
  assert.ok(lockIds.length<=budget)
  assert.equal(positions.length,lockIds.length*3)
  assert.equal(uv.length,lockIds.length*2)
  assert.ok(positions.every(Number.isFinite))
  assert.ok(uv.every(x=>x>=0&&x<=1))
  assert.ok(stations.every(j=>Number.isInteger(j)&&j>=0&&j<N))
  let next=0,index=0
  for(const {lock,first,count,columns,indexStart,indexCount} of cards){
    assert.equal(first,next)
    assert.equal(indexStart,index)
    assert.equal(indexCount,(count/columns-1)*(columns-1)*6)
    assert.equal(stations[first],0)
    assert.equal(stations[first+count-1],N-1)
    assert.ok(indices.subarray(indexStart,indexStart+indexCount).every(x=>x>=first&&x<first+count))
    for(let i=first;i<first+count;i++){
      assert.equal(lockIds[i],lock)
      if((i-first)%columns){
        assert.equal(stations[i],stations[i-1])
        assert.ok(uv[i*2]>uv[i*2-2])
      }else if(i>first){
        assert.ok(stations[i]>stations[i-1])
        assert.ok(uv[2*i+1]>uv[2*i-1])
      }
    }
    next+=count;index+=indexCount
  }
  assert.equal(next,lockIds.length)
  assert.equal(index,indices.length)
}

test('locks bend, crossed strips share motion, strict mobile budgets preserve hard seams',()=>{
  const data=fixture(70,8,'curl')
  const dense=build(data,{size:512})
  assertMesh(dense,30000)
  assert.equal(dense.cards.length,140)
  assert.ok(dense.cards.every(c=>c.kind==='crossed'))
  for(const vertexBudget of [1500,600,125]){
    const low=build(data,{vertexBudget})
    assertMesh(low,vertexBudget)
    assert.equal(new Set(low.cards.map(c=>data.clusters.seams[c.lock])).size,2)
  }
  const wave=build(fixture(1,16,'wave'))
  assertMesh(wave,30000)
  assert.ok(wave.cards.some(c=>c.kind==='arched'&&c.count>=18))
})

test('a central opening stays open, finer virtual hairs add fill, taper reaches the tips',()=>{
  const data=fixture(1,20,'split')
  const a=build(data,{children:1}),b=build(data)
  const {tile:{x,y,w,h}}=b.cards[0]
  const pixel=(layer,i,j)=>layer.coverage[4*((y+j)*layer.size+x+i)]
  function sum(layer,j){
    let s=0
    for(let i=0;i<w;i++)s+=pixel(layer,i,j)
    return s
  }
  const middle=Math.floor(h*.5)
  assert.ok(sum(b.atlas,middle)>sum(a.atlas,middle))
  assert.ok(sum(b.atlas,h-1)<sum(b.atlas,middle))
  for(let j=0;j<h;j++)assert.equal(pixel(b.atlas,Math.floor(w*.5),j),0)
  assert.ok(b.atlas.mips.length>0)
  for(const mip of b.atlas.mips){
    const d=b.atlas.size/mip.size
    assert.equal(mip.coverage[4*((y+middle)/d*mip.size+(x+w/2)/d)],0)
  }
})

test('atlas captures actual post-trim endpoints, uses raw linear flow, and is deterministic',()=>{
  const data=fixture(2,1)
  const {out}=data.input
  for(let j=0;j<N;j++)out[3*j+1]=1.68-(1.68-out[3*j+1])*.6
  const a=build(data,{children:1})
  assert.deepEqual(a,build(data,{children:1}))
  assertMesh(a,30000)
  const {coverage,flow,size}=a.atlas
  for(const {lock,tile:{x,y,w,h}} of a.cards){
    const mid=4*((y+Math.floor(h*.4))*size+x+Math.floor(w*.5))
    const tail=4*((y+Math.floor(h*.78))*size+x+Math.floor(w*.5))
    assert.ok(coverage[mid]>100)
    assert.ok(Math.abs(coverage[mid+1]/255-.4)<.025)
    assert.ok(Math.abs(flow[mid]-128)<=1)
    assert.equal(flow[mid+1],255)
    assert.equal(flow[mid+2],255)
    if(lock===0)assert.equal(coverage[tail],0)
    else assert.ok(coverage[tail]>100)
  }
})

test('a tiny texture and a single-quad limit stay within bounds',()=>{
  const data=fixture(32,2)
  const m=build(data,{size:8,vertexBudget:4})
  assertMesh(m,4)
  assert.equal(m.indices.length,6)
  assert.throws(()=>build(data,{size:0}),/atlas size/)
  assert.throws(()=>build(data,{vertexBudget:2}),/vertices/)
})

test('under a phone budget, the opaque base permits narrower, longer contour ribbons',()=>{
  const data=fixture(70,8,'wave')
  const options={size:256,vertexBudget:600,minRows:10,contourOnly:true,widthScale:.82}
  const contour=build(data,options)
  const filled=build(data,{...options,contourOnly:false,widthScale:1})
  assertMesh(contour,600)
  assert.ok(contour.cards.length>=20)
  assert.ok(contour.cards.every(c=>c.count>=10*c.columns))
  function averageWidth(m){
    let sum=0
    for(const c of m.cards){
      const k=3*c.first,r=k+3*(c.columns-1)
      sum+=Math.abs(m.positions[k]-m.positions[r])
    }
    return sum/m.cards.length
  }
  assert.ok(averageWidth(contour)<averageWidth(filled))
  assert.throws(()=>build(data,{minRows:25}),/minimum card rows/)
})

test('the coverage layer never encodes infinite optical depth on the hybrid path',()=>{
  const data=fixture(2,100,'split')
  const {atlas}=build(data,{hybrid:true,diameter:.0005})
  assert.ok(atlas.coverage.some((v,i)=>i%4===0&&v===254))
  for(const level of [atlas,...atlas.mips]){
    assert.ok(level.coverage.every((v,i)=>i%4!==0||v<255))
  }
})

test('the hybrid projects a shorter tuft onto the retained rails of a widening lock',()=>{
  const data=fixture(1,20)
  for(let j=0;j<N;j++){
    const u=(j/(N-1))**1.3,width=.002+.014*u
    for(let m=0;m<20;m++){
      // The central tuft ends at 60% of the length but fans out as far
      // as it did before cutting. The two side locks carry on.
      const x=m<10?-.4*width:m%2?width:-width
      data.input.out.set([x,1.68-.26*u*(m<10?.6:1),.08],m*stride+j*3)
    }
  }
  const mesh=build(data,{hybrid:true,children:1})
  const {cards:[{first,columns,tile:{x,y,w,h,size}}],positions,uv,atlas}=mesh
  const row=Math.floor(.48*h),v=(row+.5)/h
  const arc=i=>(uv[2*i+1]*size-y)/h
  let next=first+columns
  while(arc(next)<v)next+=columns
  const prev=next-columns,t=(v-arc(prev))/(arc(next)-arc(prev))
  const rail=col=>positions[3*(prev+col)]*(1-t)+positions[3*(next+col)]*t
  let mass=0,sum=0
  for(let col=0;col<w;col++){
    const u=(col+.5)/w
    if(u<.14||u>.86)continue
    const m=atlas.coverage[4*((y+row)*size+x+col)]
    mass+=m;sum+=m*(rail(0)*(1-u)+rail(columns-1)*u)
    assert.equal(atlas.coverage[4*((y+Math.floor(.75*h))*size+x+col)],0)
  }
  assert.ok(mass>0)
  assert.ok(Math.abs(sum/mass+.4*(.002+.014*v/.6))<.00035)
})

test('a flyaway does not move a whole rail and straight locks retain joints',()=>{
  const data=fixture(1,24)
  data.frames.coreRadii=new Float32Array(2*N).fill(.007)
  for(let j=0;j<N;j++)data.input.out[j*3]=.06
  const mesh=build(data,{hybrid:true})
  assertMesh(mesh,30000)
  for(const {first,count,columns} of mesh.cards){
    for(let i=first;i<first+count;i++){
      assert.ok(Math.abs(mesh.positions[3*i])<.012)
      if(i>=first+columns)assert.ok(mesh.stations[i]-mesh.stations[i-columns]<=4)
    }
  }
})

test('the ribbon follows a slanted cross-section with the same angular sign',()=>{
  const data=fixture(1,16)
  const {out}=data.input
  for(let k=0;k<out.length;k+=3)out[k+2]+=.3*out[k]
  const mesh=build(data,{hybrid:true})
  const [{first,count,columns}]=mesh.cards
  for(let i=first;i<first+count;i+=columns){
    const left=3*i+2,right=left+3*(columns-1)
    assert.ok(mesh.positions[right]-mesh.positions[left]>.002)
  }
})

test('two separate tufts retain a clear part and stable pigment along each strand',()=>{
  const data=fixture(1,16,'split')
  for(let j=0;j<N;j++){
    data.frames.centers[3*j+2]=-.05
    for(let m=0;m<16;m++){
      data.input.out[m*stride+3*j]=(m%2?1:-1)*(.004+.00065*(m>>1))
      data.input.out[m*stride+3*j+2]=-.05
    }
  }
  const {atlas,cards:[{tile:{x,y,w,h,size}}]}=build(data,{hybrid:true,children:1})
  const pigment=[]
  for(let col=0;col<w;col++){
    const sample=v=>4*((y+Math.floor(h*v))*size+x+col)
    if(atlas.coverage[sample(.25)]>40){
      pigment.push(atlas.coverage[sample(.25)+3])
      assert.ok(Math.abs(atlas.coverage[sample(.25)+3]-atlas.coverage[sample(.45)+3])<=1)
    }
  }
  assert.ok(Math.max(...pigment)-Math.min(...pigment)>50)
  for(const layer of [atlas,...atlas.mips]){
    const divisor=size/layer.size
    for(let row=y/divisor;row<(y+h)/divisor;row++)
      assert.equal(layer.coverage[4*(row*layer.size+Math.floor((x+w/2)/divisor))],0)
  }
})
