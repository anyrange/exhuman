import {test} from 'node:test'
import assert from 'node:assert/strict'
import {rig} from '../../scripts/qa/shape.mjs'
import {project,calculate} from '../../src/app/models.js'
import {applyPetiteFit} from '../../src/survey/petite-fit.js'
import {addGarment,createWardrobe} from '../../src/clothing/wardrobe.js'
import {createLayer} from '../../src/clothing/layers.js'

const body=await rig()
const state=applyPetiteFit(project('asian'))
state.pose='contrapposto'
state.wardrobe=createWardrobe()
for(const type of ['suntunic','sunveil'])addGarment(state.wardrobe,type)
const model=calculate(body,state)

test('a single uncut rectangular shawl frames both sides of the eye gap with the same long edge',async()=>{
  const {cutCouture}=await import('../../src/clothing/couture-cut.js')
  const item=state.wardrobe.items.find(i=>i.type==='sunveil')
  const cut=cutCouture(body,model,item)
  const [sheet]=cut.sheets.filter(s=>s.region==='scarf')
  const {start,w,h,closed}=sheet
  assert.equal(closed,false)
  const row=w+1,end=start+row*(h+1)
  const edges=new Map()
  let triangles=0
  for(let i=0;i<cut.indices.length;i+=3){
    const tri=cut.indices.subarray(i,i+3)
    if(!tri.some(k=>k>=start&&k<end))continue
    assert(tri.every(k=>k>=start&&k<end),'no welds to trim or other panels')
    triangles++
    for(let n=0;n<3;n++){
      const a=tri[n]-start,b=tri[(n+1)%3]-start
      assert(Math.abs(a%row-b%row)<=1&&Math.abs(Math.floor(a/row)-Math.floor(b/row))<=1)
      const key=Math.min(a,b)*end+Math.max(a,b)
      edges.set(key,(edges.get(key)||0)+1)
    }
  }
  assert.equal(triangles,2*w*h)
  const perimeter=new Set()
  for(let i=0;i<w;i++)for(const r of [0,h*row])perimeter.add((r+i)*end+r+i+1)
  for(let j=0;j<h;j++)for(const c of [0,w])perimeter.add((j*row+c)*end+(j+1)*row+c)
  for(const [edge,count] of edges)assert.equal(count,perimeter.delete(edge)?1:2)
  assert.equal(perimeter.size,0)
  const p=cut.positions
  const edge=Array.from({length:row},(_,i)=>p.subarray(3*(start+i),3*(start+i)+3))
  const brow=edge.findIndex(([x,y,z])=>Math.abs(x)<3&&y>1610&&z>90)
  const nose=edge.findIndex(([x,y,z])=>Math.abs(x)<3&&y>1550&&y<1575&&z>110)
  assert(brow>=0&&nose>brow)
  assert(edge.slice(brow,nose).some(([,y,z])=>y<1500&&z>70),'chest crossing')
  assert(edge.slice(brow,nose).some(([x,,z])=>Math.abs(x)<5&&z< -90),'nape turn')
  for(let j=0;j<=h;j++)for(let i=0;i<=w;i++){
    const k=2*(start+j*row+i)
    assert(Math.abs(cut.uv[k]-1.86*i/w)<1e-6&&Math.abs(cut.uv[k+1]-.52*j/h)<1e-6)
  }
})

test('a cached shawl keeps the live continuous colour across the cheek and shoulder',async t=>{
  const {encodePreview}=await import('../../src/motion/preview-encode.js')
  const {openPreview}=await import('../../src/motion/preview-cache.js')
  const item=structuredClone(state.wardrobe.items.find(i=>i.type==='sunveil'))
  const garment=createLayer(body,item,model,0,()=>model)
  t.after(()=>garment.dispose())
  garment.update(model,item,0)
  const mesh=garment.group.children[0]
  const before=mesh.geometry.attributes.color.array.slice()
  item.regions.veil.material.color='#125688'
  garment.update(model,item,0)
  assert(mesh.geometry.attributes.color.array.some((x,i)=>x!==before[i]))
  const empty=new Float32Array(3)
  const head={anchor:empty,teeth:empty,eyeLeft:empty,eyeRight:empty,lashes:empty,raw:empty}
  const frame={...model,head,dynamics:{loads:[0,0]}}
  const sample=encodePreview()(frame,[{mesh,id:item.id}])
  const first={...sample,id:0,normal:model.normals,shading:[mesh.geometry.attributes.normal.array]}
  const player=openPreview(body,frame,[item],{postMessage(){},release(){}},{layouts:[sample.layout],fps:30,count:1},first)
  t.after(()=>player.dispose())
  const cached=player.pose(0).preview.group.children[0]
  assert.deepEqual(cached.geometry.attributes.color.array,mesh.geometry.attributes.color.array)
  for(const m of cached.material){
    const live=mesh.material.find(other=>other.name===m.name)
    assert.equal(m.vertexColors,live.vertexColors,m.name)
    assert.equal(m.color.getHex(),live.color.getHex(),m.name)
  }
})

test('the same wrap reacts to a change in support without changing its flat dimensions',async()=>{
  const {cutCouture}=await import('../../src/clothing/couture-cut.js')
  const {clothSheet}=await import('../../src/clothing/cloth-sheet.js')
  const {shawlLinks}=await import('../../src/clothing/shawl-solve.js')
  const {Vector3,Quaternion}=await import('three')
  const item=state.wardrobe.items.find(i=>i.type==='sunveil')
  const cut=cutCouture(body,model,item)
  const sheet=cut.sheets.find(s=>s.wrap)
  const links=shawlLinks(cut,sheet)
  assert.deepEqual(links,shawlLinks({...cut,positions:new Float32Array(cut.positions.length)},sheet))
  for(const {kind,length} of links){
    const dx=kind===1?0:1.86/sheet.cols,dy=kind===0?0:.52/sheet.rows
    assert(Math.abs(length-Math.hypot(dx,dy))<1e-6)
  }
  const spine={q:new Quaternion(),p:new Vector3().fromArray(model.restJoints,3*body.jointNames.indexOf('spine_05'))}
  const solve=clothSheet(cut,sheet)
  const physical=item.regions.whole.physical
  // Use a single cut and the same attachment positions. Only vary the
  // width of the collision surface, leaving the head and UV grid intact.
  function drape(width,layers=[]){
    const positions=model.restPositions.slice()
    for(let k=0;k<positions.length;k+=3)if(positions[k+1]<spine.p.y+.15)positions[k]*=width
    const out=cut.positions.map(v=>v*.001)
    solve(out,physical,0,{positions},1,spine,{layers})
    assert(out.every(Number.isFinite))
    return out
  }
  const narrow=drape(.87),wide=drape(1.09)
  assert.deepEqual(drape(.87),narrow)
  const shell={positions:model.restPositions.slice(),thickness:.004,outward:false}
  assert.deepEqual(drape(.87,[shell]),narrow)
  shell.outward=true
  const layered=drape(.87,[shell])
  let lift=0
  for(let k=3*sheet.start;k<3*sheet.end;k+=3)lift=Math.max(lift,layered[k+1]-narrow[k+1])
  assert(lift>.002,'a wrapped fold should ride up onto a worn layer')
  shell.positions.fill(0)
  assert.deepEqual(drape(.87,[shell]),narrow)
  let count=0,gain=0
  for(let k=3*sheet.start;k<3*sheet.end;k+=3){
    if(cut.positions[k+1]>1540)assert.deepEqual(narrow.subarray(k,k+3),wide.subarray(k,k+3))
    if(Math.abs(cut.positions[k])>160&&cut.positions[k+1]>1300){
      gain+=Math.abs(wide[k])-Math.abs(narrow[k])
      count++
    }
  }
  assert(gain/count>.008,'both sides should follow a wider support')
})

test('the translucent flounce and train share a sewn edge on one simulation grid',async()=>{
  const {cutCouture}=await import('../../src/clothing/couture-cut.js')
  const cut=cutCouture(body,model,state.wardrobe.items.find(i=>i.type==='sunveil'))
  const panels=cut.sheets.filter(s=>s.region==='train'||s.region==='chiffon')
  assert.equal(panels.length,1)
  const [{start,w,h}]=panels
  const end=start+(w+1)*(h+1)
  const faces=name=>{
    const {start:offset,count}=cut.groups.find(g=>g.name===name)
    const ix=cut.indices.subarray(offset,offset+count)
    assert(ix.every(i=>i>=start&&i<end))
    return ix
  }
  const silk=faces('train'),border=faces('chiffon')
  assert.equal(silk.length+border.length,w*h*6)
  const inside=new Set(silk)
  const seam=[...new Set(border)].filter(i=>inside.has(i))
  // Each row of the silk has two boundary points, plus the lower hem.
  assert(seam.length>h)
  assert(seam.some(i=>i<start+w+1))
  assert(seam.some(i=>i>start+(w+1)*h/2))
})
