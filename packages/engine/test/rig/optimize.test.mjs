import test from 'node:test'
import assert from 'node:assert/strict'
import {BufferGeometry,Float32BufferAttribute,Group,Mesh,PlaneGeometry,SkinnedMesh,SphereGeometry,Uint16BufferAttribute} from 'three'
import {levelsOf,simplifierReady,thinBeard} from '../../src/rig/optimize.ts'
import {layerGaps} from '../../src/rig/layers.ts'

function skinnedGrid(segments=12){
  const geometry=new PlaneGeometry(1,1,segments,segments)
  const count=geometry.attributes.position.count
  const skinIndex=new Uint16Array(count*4)
  const skinWeight=new Float32Array(count*4)
  const morph=new Float32Array(count*3)
  for(let i=0;i<count;i++){
    const u=geometry.attributes.uv.getX(i)
    skinIndex[i*4]=0
    skinIndex[i*4+1]=1
    skinWeight[i*4]=1-u
    skinWeight[i*4+1]=u
    morph[i*3+2]=0.05
  }
  geometry.setAttribute('skinIndex',new Uint16BufferAttribute(skinIndex,4))
  geometry.setAttribute('skinWeight',new Float32BufferAttribute(skinWeight,4))
  geometry.morphAttributes.position=[new Float32BufferAttribute(morph,3)]
  geometry.morphTargetsRelative=true
  return geometry
}

const sceneOf=(...meshes)=>new Group().add(...meshes)
const triangles=g=>g.index.count/3

test('a level drops triangles and keeps skinning, UVs and expressions in step',async()=>{
  const geometry=skinnedGrid(12)
  const {show}=await levelsOf(sceneOf(new SkinnedMesh(geometry)))
  const stats=show(0.4)
  assert.equal(stats.trianglesBefore,288)
  assert.ok(stats.trianglesAfter<=.4*288&&stats.trianglesAfter>0)
  assert.equal(stats.trianglesAfter,triangles(geometry))
  const count=geometry.attributes.position.count
  assert.ok(count<169)
  for(const name of ['uv','normal','skinIndex','skinWeight'])assert.equal(geometry.attributes[name].count,count)
  assert.equal(geometry.morphAttributes.position[0].count,count)
  assert.ok(geometry.attributes.skinIndex.array instanceof Uint16Array)
  for(let i=0;i<count;i++){
    const {skinWeight,uv}=geometry.attributes
    assert.ok(Math.abs(skinWeight.getX(i)+skinWeight.getY(i)-1)<1e-5)
    assert.ok(Math.abs(skinWeight.getY(i)-uv.getX(i))<1e-6,'weights still belong to their vertex')
    assert.ok(Math.abs(geometry.morphAttributes.position[0].getZ(i)-.05)<1e-6)
  }
  for(let i=0;i<geometry.index.count;i++)assert.ok(geometry.index.getX(i)<count)
})

test('levels start from the full mesh, whatever came before, and restore gives it back',async()=>{
  const geometry=new SphereGeometry(.1,48,32),out=sceneOf(new Mesh(geometry))
  const {index}=geometry,{position}=geometry.attributes,before=[...position.array]
  const {show,restore}=await levelsOf(out)
  const first=show(.25),kept=[...geometry.index.array]
  restore()
  assert.equal(geometry.index,index)
  assert.equal(geometry.attributes.position,position)
  assert.deepEqual([...position.array],before)
  show(.05)
  restore()
  assert.deepEqual(show(.25),first)
  assert.deepEqual([...geometry.index.array],kept)
  restore()
  assert.deepEqual(show(1),{target:1,trianglesBefore:first.trianglesBefore,trianglesAfter:first.trianglesBefore,error:0})
})

test('a budget counts the whole scene, and shared geometry as often as it is drawn',async()=>{
  const shared=new SphereGeometry(.1,48,32),other=new SphereGeometry(.2,32,24)
  const {show}=await levelsOf(sceneOf(new Mesh(shared),new Mesh(shared),new Mesh(other)))
  const {trianglesBefore,trianglesAfter,error}=show(600)
  assert.equal(trianglesBefore,2*2976+1472)
  assert.ok(trianglesAfter<=630&&trianglesAfter>500,String(trianglesAfter))
  assert.ok(error>0&&error<.02)
})

test('flat parts give up their triangles before round ones',async()=>{
  const flat=new PlaneGeometry(1,1,30,30),round=new SphereGeometry(.1,40,24)
  const full=[triangles(flat),triangles(round)]
  const {show}=await levelsOf(sceneOf(new Mesh(flat),new Mesh(round)))
  show(.4)
  assert.ok(triangles(flat)/full[0]<.5*triangles(round)/full[1])
})

test('material regions are simplified without opening a gap between them',async()=>{
  const g=new PlaneGeometry(1,1,16,16),half=g.index.count/2
  g.addGroup(0,half,0)
  g.addGroup(half,half,1)
  const {show}=await levelsOf(sceneOf(new Mesh(g,[])))
  show(.3)
  assert.deepEqual(g.groups.map(x=>x.materialIndex),[0,1])
  assert.equal(g.groups[1].start,g.groups[0].count)
  assert.equal(g.groups[0].count+g.groups[1].count,g.index.count)
  const edge=g.groups.map(({start,count})=>new Set([...g.index.array].slice(start,start+count)
    .filter(v=>Math.abs(g.attributes.position.getY(v))<1e-6).map(v=>g.attributes.position.getX(v))))
  assert.equal(edge[0].size,17)
  assert.deepEqual([...edge[0]].sort(),[...edge[1]].sort())
})

test('an expression that bends a flat patch keeps the vertices that carry it',async()=>{
  const moved=async name=>{
    const g=skinnedGrid(24),target=g.morphAttributes.position[0]
    target.name=name
    for(let i=0;i<target.count;i++){
      const d=Math.hypot(g.attributes.position.getX(i),g.attributes.position.getY(i))
      target.setZ(i,d<.2?.05*(1+Math.cos(Math.PI*d/.2)):0)
    }
    const {show}=await levelsOf(sceneOf(new SkinnedMesh(g)))
    show(.35)
    const kept=g.morphAttributes.position[0]
    assert.equal(kept.name,name)
    let inside=0,outside=0
    for(let i=0;i<kept.count;i++)Math.hypot(g.attributes.position.getX(i),g.attributes.position.getY(i))<.2?inside++:outside++
    // The bump covers an eighth of the patch.
    assert.ok(inside/(inside+outside)>.25,`${inside} in, ${outside} out`)
    return Math.max(...kept.array)
  }
  assert.ok(await moved('eyeBlinkLeft')>.099)
})

test('lashes and brows lose rows and strands, and widen, but stay whole strands',async()=>{
  const rows=7,strands=40,p=[],index=[]
  for(let s=0;s<strands;s++)for(let r=0;r<rows;r++){
    const v=p.length/3
    p.push(s*.01,r*.001,0,s*.01+.0001,r*.001,0)
    if(r<rows-1)index.push(v,v+1,v+2,v+1,v+3,v+2)
  }
  const g=new BufferGeometry()
  g.setAttribute('position',new Float32BufferAttribute(p,3))
  g.setIndex(index)
  const mesh=new Mesh(g)
  mesh.name='Individual brow hairs'
  const {show,restore}=await levelsOf(sceneOf(mesh))
  const {trianglesAfter}=show(.25)
  assert.ok(trianglesAfter<=.3*strands*12&&trianglesAfter>=.2*strands*12)
  const {position}=g.attributes
  const roots=[]
  for(let i=0;i<position.count;i+=2){
    const width=position.getX(i+1)-position.getX(i)
    assert.ok(width>.00011&&width<.00031)
    if(position.getY(i)===0)roots.push((position.getX(i)+position.getX(i+1))/2)
  }
  assert.ok(roots.length>=10&&Math.max(...roots)>.35&&Math.min(...roots)<.05,'strands are spread over the whole brow')
  restore()
  assert.equal(triangles(g),strands*12)
})

test('a dense beard goes into a rig with fewer, wider hairs, and its levels thin those',async()=>{
  await simplifierReady
  const rows=7,strands=4000,p=[],index=[]
  for(let s=0;s<strands;s++)for(let r=0;r<rows;r++){
    const v=p.length/3
    p.push(s*.001,r*.001,0,s*.001+.0001,r*.001,0)
    if(r<rows-1)index.push(v,v+1,v+2,v+1,v+3,v+2)
  }
  const g=new BufferGeometry(),live=g.userData
  g.setAttribute('position',new Float32BufferAttribute(p,3))
  g.setIndex(index)
  thinBeard(g)
  assert.equal(triangles(g),24000)
  assert.ok(g.userData.hairRows<rows&&live.hairRows===undefined)
  assert.equal(g.attributes.position.count%(2*g.userData.hairRows),0)
  const mesh=new Mesh(g)
  mesh.name='Beard hairs'
  const {show}=await levelsOf(sceneOf(mesh))
  show(.5)
  assert.ok(triangles(g)<=12100&&triangles(g)>=11000)
})

const radii=g=>{
  const {position}=g.attributes
  return Array.from({length:position.count},(_,i)=>Math.hypot(position.getX(i),position.getY(i),position.getZ(i)))
}
const near=(a,b,by=1e-5)=>Math.abs(a-b)<by

test('covered layers sink until each has room to move, at every level',async()=>{
  const skin=new SphereGeometry(.1,48,32),tights=new SphereGeometry(.1005,48,32),skirt=new SphereGeometry(.101,48,32)
  const gaps=layerGaps([skin,tights,skirt])
  assert.equal(gaps.get(skin).itemSize,2)
  assert.ok(!gaps.has(skirt))
  const {show,restore}=await levelsOf(sceneOf(new Mesh(skin),new Mesh(tights),new Mesh(skirt)),{gaps})
  show(1)
  assert.ok(radii(skin).every(r=>near(r,.093,3e-5)),'two layers of 4 mm above it')
  assert.ok(radii(tights).every(r=>near(r,.097,3e-5)))
  assert.ok(radii(skirt).every(r=>near(r,.101)))
  restore()
  assert.ok(radii(skin).every(r=>near(r,.1)))
  show(.1)
  assert.ok(Math.max(...radii(skin))<.093&&Math.max(...radii(tights))<.097)
  assert.ok(radii(skirt).every(r=>near(r,.101)))
})

test('skin with room under loose clothing stays where it is',async()=>{
  const skin=new SphereGeometry(.1,12,8),loose=new SphereGeometry(.108,12,8),far=new SphereGeometry(.2,12,8)
  const gaps=layerGaps([skin,loose,far])
  for(let i=0;i<gaps.get(skin).count;i++)assert.equal(gaps.get(skin).getY(i),Infinity)
  const {show}=await levelsOf(sceneOf(new Mesh(skin),new Mesh(loose),new Mesh(far)),{gaps})
  show(1)
  assert.ok(radii(skin).every(r=>near(r,.1)))
})
