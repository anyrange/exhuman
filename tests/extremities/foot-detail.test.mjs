import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {resolveAsset} from '../../services/epic-paths.mjs'
import {loadEpic} from '../../src/epic/index.js'
import {loadPoseSkin} from '../../src/posing/index.js'
import {normalizeProject} from '../../src/app/storage.js'
import {checkedFootDetail,createFootDetail,sourceFootDetail} from '../../src/extremities/foot-detail.js'

const bytes=file=>readFileSync(resolveAsset('public/'+file))
const poseSkin=await loadPoseSkin({bytes:bytes('posing/skin-v1.bin')})
const body=await loadEpic({bytes:bytes('epic/form-v1.bin'),poseSkin})
const buffer=()=>({array:new Float32Array(body.vertexCount*4)})
const mesh={geometry:{attributes:{footField:buffer(),footRelief:buffer(),footVein:buffer()}}}

test('foot detail validates both sides and remains opt-in for saved projects',()=>{
  const project={engine:'epic',preset:'neutral',look:{}}
  assert.equal(normalizeProject(project).look.footDetail,undefined)
  project.look.footDetail=sourceFootDetail
  assert.deepEqual(normalizeProject(JSON.parse(JSON.stringify(project))).look.footDetail,sourceFootDetail)
  const input=checkedFootDetail({left:{veins:-30,trunk:20,recovery:Infinity},right:'invalid'})
  assert.equal(input.left.veins,0)
  assert.equal(input.left.trunk,14)
  assert.equal(input.left.recovery,.72)
  assert.equal(input.right,undefined)
})

test('single-sided relief leaves nails, opposite side and other regions untouched',()=>{
  const layer=createFootDetail({body,mesh,settings:{left:sourceFootDetail.left}})
  const positions=body.anchor.slice()
  layer.update({positions})
  let count=0,peak=0
  for(let i=0;i<body.vertexCount;i++){
    const j=i*3,p=body.anchor
    const distance=Math.hypot(p[j]-positions[j],p[j+1]-positions[j+1],p[j+2]-positions[j+2])
    if(p[j]<0||p[j+1]>.2||body.nailMask[i])assert.equal(distance,0)
    if(distance>0)count++
    peak=Math.max(peak,distance)
  }
  assert.ok(count>500&&peak>.001&&peak<=.00301)
  layer.dispose()
  for(const a of Object.values(mesh.geometry.attributes))assert.ok(!a.array.some(Boolean))
})

test('pressure suppresses relief and causes transient warmth after release, then resets on seek',()=>{
  const layer=createFootDetail({body,mesh})
  const pressure=new Float32Array(body.vertexCount)
  const run=(time,weight)=>{
    const positions=body.anchor.slice()
    layer.update({positions,time,pressure:pressure.fill(weight)})
    return {positions,field:mesh.geometry.attributes.footField.array.slice()}
  }
  const cold=run(0,0)
  const loaded=run(.033,1)
  const released=run(.066,0)
  const recovering=run(.19,0)
  const i=cold.field.findIndex((v,i)=>i%4===0&&v>.1)
  assert.ok(i>=0)
  assert.deepEqual(loaded.positions,body.anchor)
  assert.ok(loaded.field[i]<cold.field[i]&&released.field[i]>recovering.field[i]&&recovering.field[i]>cold.field[i])
  assert.deepEqual(run(0,0),cold)
  layer.dispose()
})

test('lateral folds follow forefoot bend and release in neutral',()=>{
  const {footRelief}=mesh.geometry.attributes
  const layer=createFootDetail({body,mesh})
  const activation=()=>footRelief.array.reduce((max,x,i)=>i%4===1?Math.max(max,x):max,0)
  layer.update({positions:body.anchor.slice()})
  assert.equal(activation(),0)
  const bent=body.anchor.slice()
  for(let j=0;j<bent.length;j+=3){
    if(bent[j]<0||bent[j+1]>.075||bent[j+2]<.14)continue
    const y=bent[j+1]-.015,z=bent[j+2]-.14
    bent[j+1]=.015+y*Math.cos(1.25)+z*Math.sin(1.25)
    bent[j+2]=.14+z*Math.cos(1.25)-y*Math.sin(1.25)
  }
  layer.update({positions:bent,time:.033})
  assert.ok(activation()>.7)
  layer.update({positions:body.anchor.slice(),time:.066})
  assert.equal(activation(),0)
  layer.dispose()
})

test('dorsal vessel paths share junctions, include loops and taper into the skin',async()=>{
  const {footVeinRoutes,footVeinGLSL}=await import('../../src/extremities/foot-veins.js')
  const links=new Map()
  let segments=0
  for(const route of footVeinRoutes){
    for(const [i,[point,radius,visibility]] of route.entries()){
      assert.ok(radius>0&&visibility>=0&&visibility<=1)
      if(!links.has(point))links.set(point,new Set())
      if(!i)continue
      const previous=route[i-1][0]
      assert.ok(Math.hypot(point[0]-previous[0],point[1]-previous[1])>1)
      links.get(point).add(previous)
      links.get(previous).add(point)
      segments++
    }
  }
  const seen=new Set([footVeinRoutes[0][0][0]])
  for(const point of seen)for(const to of links.get(point))seen.add(to)
  assert.equal(seen.size,links.size)
  assert.ok(segments>=links.size,'the venous graph should have a return path')
  for(const route of footVeinRoutes)for(const [point,,strength] of route){
    if(links.get(point).size===1)assert.equal(strength,0,'unconnected tip must fade out')
  }
  assert.doesNotMatch(footVeinGLSL,/NaN|Infinity/)
})

test('vascular color and relief follow tension and contact without changing the pose or drifting',()=>{
  const {footVein}=mesh.geometry.attributes
  const noVessels=createFootDetail({body,mesh,settings:{left:{...sourceFootDetail.left,veins:0}}})
  const baseline=body.anchor.slice()
  noVessels.update({positions:baseline,pressure:new Float32Array(body.vertexCount)})
  assert.ok(footVein.array.every((x,i)=>i%4!==3||x===0))
  noVessels.dispose()
  const layer=createFootDetail({body,mesh,settings:{left:sourceFootDetail.left}})
  const run=(time,weight,scale=1)=>{
    const positions=body.anchor.map(v=>v*scale)
    const pressure=new Float32Array(body.vertexCount).fill(weight)
    layer.update({positions,time,pressure})
    return {positions,atlas:footVein.array.slice()}
  }
  const neutral=run(0,0)
  assert.deepEqual(neutral.positions,baseline)
  let peak=3,n=0
  for(let i=0;i<body.vertexCount;i++){
    const strength=neutral.atlas[i*4+3]
    if(!strength)continue
    assert.ok(body.anchor[i*3]>0&&body.anchor[i*3+1]>.009&&body.anchor[i*3+1]<.15)
    assert.ok(!body.nailMask[i])
    if(strength>neutral.atlas[peak])peak=i*4+3
    n++
  }
  assert.ok(n>50)
  const stretch=run(.02,0,1.11).atlas
  assert.ok(stretch[peak]>neutral.atlas[peak])
  assert.ok(stretch.every((x,i)=>i%4===3||x===neutral.atlas[i]))
  assert.equal(run(.04,1).atlas[peak],0)
  const first=run(.06,0).atlas[peak],later=run(.23,0).atlas[peak]
  assert.ok(first>0&&first<later&&later<neutral.atlas[peak])
  assert.deepEqual(run(0,0).atlas,neutral.atlas)
  layer.dispose()
  assert.ok(footVein.array.every(x=>x===0))
})

test('playback foot shading matches a full body normal pass at the displacement boundary',async()=>{
  const {normals}=await import('../../src/math/mesh.js')
  const layer=createFootDetail({body,mesh})
  const positions=body.anchor.slice()
  const source=normals(positions,body.triangles),out=source.slice()
  layer.update({positions})
  layer.shade(positions,source,out)
  assert.deepEqual(out,normals(positions,body.triangles))
  layer.dispose()
})
