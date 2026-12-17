import {applyPetiteFit} from '../../src/survey/petite-fit.js'
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {Group,Vector3} from 'three'
import {MeshBVH} from 'three-mesh-bvh'
import {rig} from '../../scripts/qa/shape.mjs'
import {project,calculate} from '../../src/app/models.js'
import {createDynamics} from '../../src/dynamics/engine.js'
import {createFitted} from '../../src/clothing/fitted.js'
import {garmentPreview} from '../../src/clothing/tailored.js'
import {poseDrag} from '../../src/posing/ik.js'
import {buildShell,shellSettings} from '../../src/clothing/fitted-shell.js'
import {addGarmentPreset} from '../../src/clothing/atelier.js'
import {createGarment,editRegion,normalizeWardrobe} from '../../src/clothing/wardrobe.js'
import {garmentContacts,bandEdge,bandCoordinate} from '../../src/clothing/contact.js'
import {garmentUniforms} from '../../src/clothing/shader.js'

const body=await rig()
const dt=1/60
const at=(arr,id)=>new Vector3().fromArray(arr,3*id)
function closest(mesh,region,target){
  const {geometry:g,material}=mesh
  const group=g.groups.find(s=>material[s.materialIndex].name===region)
  let index,best=Infinity,face
  const p=g.attributes.position.array,t=g.index.array
  for(let i=group.start;i<group.start+group.count;i++){
    const d=at(p,t[i]).distanceToSquared(target)
    if(d<best){
      best=d;index=t[i]
      const j=i-i%3
      face={a:t[j],b:t[j+1],c:t[j+2],materialIndex:group.materialIndex}
    }
  }
  return {object:mesh,face,point:mesh.localToWorld(at(p,index))}
}

test('posing a knee keeps fitted stitches on their skin anchors without changing the settled knit',t=>{
  const s=applyPetiteFit(project('asian')),model=calculate(body,s),item=createGarment('stocking')
  const layer=createFitted(body,item)
  t.after(()=>layer.dispose())
  const pressed=createDynamics(body,model).garments(model,{},{garments:garmentContacts({items:[item]})})
  layer.update(pressed,item,0)
  const shell=layer.shell,{geometry}=shell
  const {position,normal}=geometry.attributes
  const p=position.array,n=normal.array,start=p.slice()
  const follow=garmentPreview(body,model,model.positions.slice(),[layer.group],new Map([[geometry,shell]]))
  poseDrag({body,s,model},'calf_r',new Vector3(0,0,1))(s,new Vector3(0,.14,0))
  const moved=calculate(body,s)
  follow({pose:{}},moved)
  const support=shell.fitRest(moved.positions)
  const i=shell.part.findIndex((part,k)=>shell.keys[part]==='leg'&&shell.ref[3*k]<0&&Math.abs(shell.ref[3*k+1]-.45)<.03)
  assert.ok(i>=0)
  assert.ok(at(position.array,i).distanceTo(at(support,i))<.01)
  assert.ok(at(position.array,i).distanceTo(at(p,i))>.1)
  assert.deepEqual(p,start)
  for(const [a,b] of shell.wrap)assert.deepEqual(at(position.array,a),at(position.array,b))
  follow()
  assert.equal(position.array,p)
  assert.equal(normal.array,n)
})

test('continuous ankle, heel, toe and band with only two open cuff boundaries',()=>{
  const item=createGarment('stocking'),settings=shellSettings(item)
  const frame=calculate(body,applyPetiteFit(project('asian')))
  const pressed=createDynamics(body,frame).garments(frame,{},{garments:garmentContacts({items:[item]})})
  const {geometry,baseVertex,restFaces,keys,h}=buildShell(body,pressed.refinement,settings)
  try{
    const edges=new Map()
    for(let k=0;k<restFaces.length;k+=3)for(let q=0;q<3;q++){
      const a=baseVertex[restFaces[k+q]],b=baseVertex[restFaces[k+(q+1)%3]]
      const key=Math.min(a,b)*baseVertex.length+Math.max(a,b)
      edges.set(key,(edges.get(key)||0)+(a<b?1:-1))
    }
    let open=0
    for(const [k,n] of edges){
      if(n===0)continue
      open++
      assert.equal(Math.abs(n),1)
      const a=Math.floor(k/baseVertex.length),b=k%baseVertex.length
      assert.ok(Math.abs(h[a]-settings.edge)<1e-6&&Math.abs(h[b]-settings.edge)<1e-6)
    }
    assert.ok(open>100)
    assert.deepEqual(keys,['band','leg','heel','toe'])
  }finally{geometry.dispose()}
})

test('paired high top joins both legs under one waist and releases both bands',()=>{
  const item=createGarment('stocking')
  item.regions.band.fit.highTop=true
  const settings=shellSettings(item),pose=calculate(body,applyPetiteFit(project('asian')))
  const {geometry,keys,restFaces,baseVertex,h,ref,origin,project:fit}=buildShell(body,null,settings)
  try{
    fit(pose)
    assert.deepEqual(keys,['leg','heel','toe'])
    assert.deepEqual(garmentContacts({items:[item]}),[])
    let joined=false
    for(const id of restFaces){
      const i=baseVertex[id]
      assert.ok(Math.abs(ref[3*i])<.3&&h[i]<settings.edge+1e-6)
      if(Math.abs(ref[3*i])<.001&&origin[3*i+1]>.8)joined=true
    }
    assert.ok(joined)
    item.side='left'
    assert.ok(shellSettings(item).width>0)
    assert.equal(garmentContacts({items:[item]}).length,1)
  }finally{geometry.dispose()}
})

test('fitted forefoot spans the toe valleys and clears both posed feet',()=>{
  const pose=calculate(body,applyPetiteFit(project('asian'))),item=createGarment('stocking')
  const runtime=createFitted(body,item)
  try{
    runtime.update(pose,item,dt)
    const g=runtime.group.children[0].geometry
    const gap=g.attributes.toeClearance
    assert.equal(gap.count,g.attributes.position.count)
    assert.ok(gap.array.every(x=>x>=0&&x<.025))
    assert.ok(gap.array.some(x=>x>.005))
    const tree=new MeshBVH(g,{indirect:true}),hit={},point=new Vector3(),normal=new Vector3()
    let checked=0
    for(let i=0;i<body.anchor.length;i+=3){
      if(body.anchor[i+1]>.09||body.anchor[i+2]<.12)continue
      point.fromArray(pose.positions,i)
      tree.closestPointToPoint(point,hit)
      normal.fromBufferAttribute(g.attributes.normal,g.index.getX(hit.faceIndex*3))
      assert.ok(hit.point.sub(point).dot(normal)>0)
      checked++
    }
    assert.ok(checked>3500)
  }finally{runtime.dispose()}
})

test('pressure follows the fitted mesh, an active pull releases its arc, and the rig stays intact',()=>{
  const frame=calculate(body,applyPetiteFit(project('asian')))
  const item=createGarment('stocking'),runtime=createFitted(body,item),sim=createDynamics(body,frame)
  const ref=frame.positions.slice(),saved=structuredClone(item)
  const contactAt=(_,side,point)=>runtime.contact(side,point)
  let time=0
  const advance=()=>{
    const pose=sim.garments(frame,{},{garments:garmentContacts({items:[item]}),contactTime:time+=dt*1000,contactAt})
    runtime.update(pose,item,dt)
    return pose
  }
  try{
    const pose=advance()
    const mesh=runtime.group.children[0]
    assert.ok(pose.refinement)
    assert.ok(mesh.geometry.attributes.position.count>15000)
    const hit=closest(mesh,'band',new Vector3(.09,.50,.09))
    const pick=runtime.pick(hit)
    assert.equal(pick.region,'band')
    const center=new Vector3(.1,bandEdge(item.regions.band.fit.height)-.0125,.096)
    assert.equal(runtime.contact('l',center),1)
    runtime.pull(pick.index,hit.point.clone().add(new Vector3(0,0,.09)))
    for(let i=0;i<12;i++)advance()
    assert.ok(runtime.contact('l',center)<.05)
    assert.equal(runtime.contact('r',center),1)
    assert.ok(mesh.geometry.attributes.lift.array[pick.index]>.04)
    assert.equal(runtime.tears,0)
    assert.equal(mesh,runtime.group.children[0])
    assert.equal(runtime.pin(pick.index,true),true)
    runtime.release();advance()
    assert.equal(runtime.pinCount,1)
    assert.deepEqual(runtime.pinIndices(),[pick.index])
    assert.ok(runtime.contact('l',center)<.05)
    assert.equal(runtime.pin(pick.index),false)
    advance()
    assert.equal(runtime.contact('l',center),1)
    assert.deepEqual(ref,frame.positions)
    assert.deepEqual(item,saved)
  }finally{runtime.dispose()}
})

test('knit pull accumulates a local run, alters drawn triangles and supports exact repair',()=>{
  const frame=calculate(body,applyPetiteFit(project('asian'))),item=createGarment('stocking')
  const runtime=createFitted(body,item)
  const parent=new Group()
  parent.add(runtime.group)
  runtime.group.position.x=.41
  runtime.group.rotation.y=.2
  try{
    runtime.update(frame,item,dt)
    const mesh=runtime.group.children[0]
    const hit=closest(mesh,'leg',new Vector3(.11,.32,.08))
    const {index,region}=runtime.pick(hit)
    assert.equal(region,'leg')
    const start=at(runtime.positions,index),idx=runtime.indices.slice()
    const target=start.clone().add(new Vector3(.03,.02,.16))
    runtime.pull(index,target.toArray())
    for(let i=0;i<22;i++)runtime.update(frame,item,dt)
    assert.ok(runtime.tears>=1)
    assert.ok(runtime.damage[index]>.9)
    assert.ok(runtime.indices.some((v,i)=>v!==idx[i]))
    assert.equal(runtime.positions.every(Number.isFinite),true)
    assert.ok(at(runtime.positions,index).distanceTo(start)>.06)
    const oldGeometry=mesh.geometry
    editRegion(item,'leg','material','color','#254f99')
    runtime.update(frame,item,dt,'damage')
    assert.equal(mesh.geometry,oldGeometry)
    assert.equal(mesh.material.find(m=>m.name==='leg').color.getHex(),0x254f99)
    assert.ok(runtime.tears>=1)
    runtime.reset()
    runtime.update(frame,item,dt)
    assert.ok(at(runtime.positions,index).distanceTo(start)<1e-6)
    assert.deepEqual(runtime.indices,idx)
    assert.equal(runtime.active,false)
    assert.equal(runtime.damage.some(x=>x!==0),false)
    editRegion(item,'leg','damage','enabled',false)
    assert.equal(runtime.tear(index),false)
    const m=mesh.material[0]
    runtime.dispose()
    assert.equal(garmentUniforms(m),undefined)
    assert.equal(parent.children.length,0)
  }finally{runtime.dispose()}
})

test('sliding ribbon follows leg, side, angle, grip and adjustable bow placement',()=>{
  const frame=calculate(body,applyPetiteFit(project('asian'))),item=createGarment('ribbon')
  const runtime=createFitted(body,item)
  try{
    runtime.update(frame,item,dt)
    assert.equal(runtime.group.children.length,2)
    const [mesh,bow]=runtime.group.children
    const initial=bow.geometry.boundingSphere.center.clone()
    assert.ok(initial.x>0)
    const start=mesh.geometry.boundingSphere.center.clone()
    const drag=start.clone().add(new Vector3(0,-.05,0))
    const high=runtime.slide(start,frame)-runtime.slide(drag,frame)
    runtime.release()
    item.regions.band.contact.grip=0
    const low=runtime.slide(start,frame)-runtime.slide(drag,frame)
    assert.ok(high>15&&low>high)
    item.regions.band.fit.height=25
    runtime.release()
    runtime.update(frame,item,dt)
    assert.ok(bow.geometry.boundingSphere.center.y<initial.y-.025)
    assert.ok(runtime.active)
    const first=bow.geometry.boundingSphere.center.clone()
    item.regions.bow.fit.turn=90
    runtime.update(frame,item,dt)
    assert.ok(bow.geometry.boundingSphere.center.distanceTo(first)>.05)
    item.side='both'
    runtime.update(frame,item,dt)
    assert.equal(runtime.group.children.length,3)
    assert.ok(runtime.group.children[2].geometry.boundingSphere.center.x<0)
    assert.ok(runtime.group.children.every(m=>m.geometry.attributes.position.array.every(Number.isFinite)))
  }finally{runtime.dispose()}
})

test('copies clear underlying fitted layers only on the overlapping side and return after reordering',()=>{
  const frame=calculate(body,applyPetiteFit(project('asian')))
  const item=createGarment('stocking'),left=createGarment('stocking',{side:'left'})
  const inner=createFitted(body,left),outer=createFitted(body,item)
  try{
    inner.update(frame,left,dt)
    outer.update(frame,item,dt)
    const base=outer.positions.slice(),surface=outer.cloth
    outer.update(frame,item,dt,'',[inner.cloth])
    assert.equal(surface,outer.cloth)
    assert.ok(surface.left>surface.right+.0005)
    const changed=new Set()
    for(let i=0;i<base.length;i+=3)if(base[i]!==outer.positions[i])changed.add(Math.sign(base[i]))
    assert.deepEqual([...changed],[1])
    outer.update(frame,item,dt,'',[])
    assert.deepEqual(outer.positions,base)
  }finally{inner.dispose();outer.dispose()}
})

test('sliding a garter keeps the live pressure patch and matches a fresh fit',()=>{
  const state=applyPetiteFit(project('asian')),model=calculate(body,state)
  const tights=addGarmentPreset(state,'tights'),tie=addGarmentPreset(state,'garter')
  const fit=()=>{
    const engine=createDynamics(body,model),inner=createFitted(body,tights),outer=createFitted(body,tie)
    return {
      update(){
        const frame=engine.garments(model,{},{garments:garmentContacts(state.wardrobe)})
        inner.update(frame,tights)
        outer.update(frame,tie,0,'',[inner.cloth])
        return {patch:frame.refinement,material:outer.group.children[0].material[0],
          band:outer.positions,knit:inner.positions,strain:inner.strain}
      },
      dispose(){outer.dispose();inner.dispose()}
    }
  }
  const live=fit()
  try{
    const first=live.update()
    for(const height of [0,52,100,48]){
      tie.regions.band.fit.height=height
      const cold=fit()
      try{
        const actual=live.update(),expected=cold.update()
        assert.equal(actual.patch,first.patch)
        assert.equal(actual.material,first.material)
        assert.deepEqual(actual.patch.normals,expected.patch.normals)
        for(const key of ['band','knit','strain'])assert.deepEqual(actual[key],expected[key])
      }finally{cold.dispose()}
    }
  }finally{live.dispose()}
})

test('satin garter survives save, presses one thigh through tights and releases cleanly',()=>{
  const state=applyPetiteFit(project('asian')),model=calculate(body,state)
  addGarmentPreset(state,'tights')
  // Exercise the full pressure curve at the original 5 mm test depth.
  const garter=addGarmentPreset(state,'garter')
  garter.regions.band.fit.height=48
  garter.regions.band.contact.depth=5
  const wardrobe=normalizeWardrobe(JSON.parse(JSON.stringify(state.wardrobe)))
  const [tie,tights]=wardrobe.items
  assert.equal(tie.regions.bow.fit.fan,true)
  const engine=createDynamics(body,model)
  const simulate=()=>engine.garments(model,{},{garments:garmentContacts(wardrobe)})
  const frame=simulate()
  assert.deepEqual(frame.garmentPressure.map(p=>p.side),['l'])
  assert.ok(frame.garmentPressure[0].peak>.003&&frame.garmentPressure[0].peak<=.005)
  // Sample the signed displacement on both sides of the 16 mm band.
  // A peak-only test used to pass even with two abrupt lips at the edges.
  const center=bandEdge(tie.regions.band.fit.height)-.008
  const distances=[-40,-24,-16,-8,0,8,16,24,40]
  const samples=distances.map(()=>[])
  let displacement=0
  for(const i of engine.regions.legs){
    const d=at(frame.positions,i).distanceTo(at(model.positions,i))
    if(engine.ids.side[i]==='r')assert.equal(d,0)
    else {
      displacement=Math.max(displacement,d)
      const y=(bandCoordinate(...body.anchor.subarray(i*3,i*3+3))-center)*1000
      const j=distances.findIndex(mm=>Math.abs(mm-y)<2)
      if(j>=0)samples[j].push(at(model.positions,i).sub(at(frame.positions,i)).dot(at(model.normals,i)))
    }
  }
  assert.ok(displacement>.002)
  const depth=samples.map(values=>values.reduce((a,b)=>a+b,0)/values.length)
  for(const sign of [-1,1]){
    const [edge,near,far,bulge]=[1,2,3,4].map(offset=>depth[4+offset*sign])
    assert.ok(edge>depth[4]*.85&&near<edge&&near>depth[4]*.45)
    assert.ok(far>0&&far<near)
    assert.ok(bulge<0&&bulge>-.0015)
  }
  const inner=createFitted(body,tights),outer=createFitted(body,tie)
  try{
    inner.update(frame,tights,dt)
    const update=()=>outer.update(frame,tie,dt,'',[inner.cloth])
    update()
    assert.ok(outer.cloth.left>inner.cloth.left)
    const shadow=inner.group.children[0].geometry.attributes.occlusion.array
    assert.ok(shadow.some(value=>value>.3))
    const bow=outer.group.children[1]
    bow.geometry.computeBoundingBox()
    const size=bow.geometry.boundingBox.getSize(new Vector3())
    assert.ok(size.y>.14&&size.x>.075)
    // At rest the long tail hangs clear of the knot without curling back.
    const {position,uv}=bow.geometry.attributes
    const centers=[]
    for(let i=bow.geometry.index.getX(bow.geometry.groups[1].start);i<position.count;i++){
      if(Math.abs(uv.getY(i)-.011)<1e-6)centers.push(position.getX(i))
    }
    const tip=centers.at(-1)
    assert.ok(tip-centers[0]>.012,'long tail should hang clear of the short tail')
    assert.ok(Math.max(...centers)-tip<.008,'long tail should not hook back under the knot')
    editRegion(tie,'bow','fit','fan',false)
    update()
    assert.equal(bow.parent,null)
    assert.equal(outer.group.children.length,2)
    tie.visible=false
    inner.update(frame,tights,dt)
    assert.ok(shadow.every(value=>value===0))
    assert.equal(simulate(),model)
  }finally{inner.dispose();outer.dispose()}
})

test('ankle knit shortens in flexion and clears under tension without pulling through the leg',()=>{
  const s=applyPetiteFit(project('asian')),item=createGarment('stocking')
  const runtime=createFitted(body,item)
  try{
    runtime.update(calculate(body,s))
    const {ankleRest:r,waleStrain:w,lift}=runtime.group.children[0].geometry.attributes
    const front=[],inner=[]
    let edge,d=Infinity
    for(let i=0;i<r.count;i++){
      if(Math.abs(r.getY(i)-90)>9)continue
      if(Math.abs(r.getX(i)-8)<15&&r.getZ(i)>38)front.push(i)
      if(r.getX(i)<-20&&r.getZ(i)>4)inner.push(i)
      const score=(r.getX(i)-44)**2+(r.getZ(i)-10)**2
      if(score<d){edge=i;d=score}
    }
    assert.ok(front.length>10&&inner.length>3&&d<150)
    const mean=()=>front.reduce((sum,i)=>sum+w.getX(i),0)/front.length
    const atRest=mean()
    assert.ok(Math.abs(atRest)<.05)
    for(const angle of [17,-22]){
      s.angles.foot_l=[0,0,angle]
      runtime.update(calculate(body,s))
      assert.ok(angle>0?mean()<-.11:mean()>.08)
    }
    s.angles.foot_l=[0,0,0]
    const neutral=calculate(body,s)
    runtime.update(neutral)
    assert.equal(mean(),atRest)
    runtime.pull(edge,at(runtime.positions,edge).add(new Vector3(.04,.01,.005)))
    for(let i=0;i<30;i++)runtime.update(neutral,item,dt)
    assert.ok(lift.getX(edge)>.025)
    assert.ok(inner.every(i=>lift.getX(i)<.002))
    runtime.release()
    for(let i=0;i<150&&runtime.pulling;i++)runtime.update(neutral,item,dt)
    assert.equal(runtime.pulling,false)
    assert.equal(mean(),atRest)
    assert.equal(lift.getX(edge),0)
  }finally{runtime.dispose()}
})
