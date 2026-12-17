import test from 'node:test'
import assert from 'node:assert/strict'
import {Vector3,Quaternion,MeshStandardMaterial} from 'three'
import {wearSilverSet,addGarmentPreset} from '../../src/clothing/atelier.js'
import {surfaceFamily,supportsTool} from '../../src/clothing/definitions.js'
import {addGarment,createGarment,createWardrobe,duplicateGarment,editRegion,normalizeWardrobe,packWardrobe} from '../../src/clothing/wardrobe.js'
import {createLayer} from '../../src/clothing/layers.js'
import {bandOcclusionAt,jewelryShadows} from '../../src/clothing/jewelry-shadow.js'
import {jewelryDesign} from '../../src/clothing/jewelry-design.js'
import {fingers,toes} from '../../src/extremities/controls.js'
import {previewOutfit} from '../../src/motion/preview-input.js'

test('silver set adds four independent layers in one operation and survives a project round trip',()=>{
  const state={look:{clothing:false}}
  const top=addGarmentPreset(state,'sandTop')
  wearSilverSet(state)
  const w=state.wardrobe
  assert.deepEqual(w.items.map(i=>[i.type,i.side,i.digit]),[
    ['diamondCuff','right',undefined],['railCuff','left',undefined],
    ['silverStack','right','bigtoe'],['silverRing','right','indextoe'],['sandTop','both',undefined]
  ])
  assert.equal(w.items.at(-1),top)
  const ring=duplicateGarment(w,w.items[3].id)
  ring.side='both'
  ring.digit='pinky'
  editRegion(ring,'whole','fit','clearance',.43)
  editRegion(ring,'whole','material','color','#ffaa33')
  assert.deepEqual(normalizeWardrobe(packWardrobe(w)),w)
  assert.deepEqual(previewOutfit(state).items,[top])
  assert.equal(surfaceFamily(ring),'jewelry')
  assert.ok(supportsTool(ring,'select'))
  assert.ok(!supportsTool(ring,'pull'))
  assert.equal(createGarment('silverRing',{digit:'constructor'}).digit,'indextoe')
  while(w.items.length<30)addGarment(w,'ribbon')
  assert.throws(()=>wearSilverSet(state),/32 garments/)
  assert.equal(w.items.length,30)
})

test('stack has four closed, separated bands with real inner and outer walls',()=>{
  const {points,faces}=jewelryDesign('silverStack')
  const edges=new Map(),ranges=new Map()
  for(let i=0;i<faces.length;i+=3){
    for(let j=0;j<3;j++){
      const a=faces[i+j],b=faces[i+(j+1)%3],key=Math.min(a,b)+':'+Math.max(a,b)
      edges.set(key,(edges.get(key)??0)+1)
      const [,y,h]=points[a],band=Math.floor(y*84/31+2)
      const r=ranges.get(band)??[Infinity,-Infinity]
      ranges.set(band,[Math.min(h,r[0]),Math.max(h,r[1])])
      assert.equal(band,Math.floor(points[b][1]*84/31+2))
    }
  }
  assert.equal(ranges.size,4)
  for(const [inner,outer] of ranges.values())assert.ok(outer-inner>.08)
  for(const n of edges.values())assert.equal(n,2)
})

// Two mirrored sets of cylindrical skin sections with different radii.
// A finger and its neighbours exercise the same skin ownership as the editor.
function fixture(){
  const jointNames=[],joints=[],rotations=[],positions=[],jointIds=[],neighbors=[]
  function joint(name,x,y,z){
    joints.push(x,y,z)
    rotations.push(0,0,0,1)
    return jointNames.push(name)-1
  }
  for(const sign of [1,-1]){
    const side=sign>0?'_l':'_r'
    for(const [i,digit] of [...fingers,...toes].entries()){
      const x=sign*((i<5?.46:.10)+.026*(i%5)),y=i<5?1:.02
      const root=joint(digit+(digit==='thumb'?'_02':'_01')+side,x,y,0)
      joint(digit+(digit==='thumb'?'_03':'_02')+side,x,y,.03)
      const radius=sign>0?.008:.010
      for(let k=0;k<32;k++){
        const angle=k*Math.PI/16
        for(const z of [0,.06]){
          positions.push(x+radius*Math.cos(angle),y+radius*Math.sin(angle),z)
          jointIds.push(root)
          neighbors.push(neighbors.length+(z?-1:1))
        }
      }
    }
  }
  const offsets=Array.from({length:jointIds.length+1},(_,i)=>i)
  const body={anchor:positions,jointNames,offsets,jointIds,weights:jointIds.map(()=>1),topology:{offsets,neighbors}}
  return {body,frame:{positions,joints,rotations,restPositions:positions,restJoints:joints,restRotations:rotations}}
}

test('a stack follows a skewed toe section without shifting its projected band rows',()=>{
  const {body,frame}=fixture()
  const {jointIds,jointNames}=body
  const slope=.28
  for(let i=0;i<jointIds.length;i++){
    if(jointIds[i]!==jointNames.indexOf('bigtoe_01_r'))continue
    frame.positions[3*i]+=slope*frame.positions[3*i+2]
  }
  const item=createGarment('silverStack',{side:'right'})
  const layer=createLayer(body,item,frame,0,()=>frame)
  layer.update(frame,item)
  const mesh=layer.group.children[0],p=mesh.geometry.attributes.position
  const bands=item.accessory.design.bands
  const count=p.count/bands.length
  for(const [i,band] of bands.entries()){
    let min=Infinity,max=-Infinity,z
    const point=new Vector3()
    for(let j=i*count+24;j<(i+1)*count;j+=32){
      point.fromBufferAttribute(p,j)
      min=Math.min(min,point.x)
      max=Math.max(max,point.x)
      z=point.z
      assert.ok(Math.abs(point.applyMatrix4(mesh.projection).y-band.y/84)<1e-5)
    }
    // Every full section of this deliberately skewed cylinder has the
    // same radius, with the centre shifted in proportion to its height.
    assert.ok(Math.abs((min+max)/2-slope*z)<.0002)
  }
  layer.dispose()
})

test('each digit fits independently on both sides and follows joint rotation without resizing',()=>{
  const {body,frame}=fixture()
  const item=createGarment('silverRing',{side:'both'})
  const layer=createLayer(body,item,frame,0,()=>frame)
  for(const digit of [...fingers,...toes]){
    item.digit=digit
    layer.update(frame,item)
    const [left,right]=layer.group.children
    assert.ok(left.geometry.boundingSphere.radius<right.geometry.boundingSphere.radius)
    for(const mesh of [left,right]){
      assert.equal(mesh.userData.jewelryJoint,digit+(digit==='thumb'?'_02_':'_01_')+mesh.userData.side[0])
      assert.ok(mesh.geometry.attributes.position.array.every(Number.isFinite))
      assert.equal(layer.pick({object:mesh,face:{a:0}}).region,'whole')
    }
    const before=right.geometry.attributes.position.array.slice(),rotations=frame.rotations.slice()
    const q=new Quaternion().setFromAxisAngle(new Vector3(1,0,0),1.1)
    q.toArray(rotations,right.joint*4)
    layer.update({...frame,rotations,positions:frame.positions.map(()=>0)},item)
    assert.ok(right.quaternion.angleTo(q)<1e-7)
    assert.deepEqual(right.geometry.attributes.position.array,before)
  }
  item.side='left'
  layer.update(frame,item)
  assert.equal(layer.group.children.length,1)
  layer.dispose()
  assert.equal(layer.group.children.length,0)
})

test('a toe band follows lateral contact without sliding along the shaft or resizing',()=>{
  const {body,frame}=fixture(),item=createGarment('silverRing',{digit:'indextoe',side:'both'})
  const layer=createLayer(body,item,frame,0,()=>frame)
  layer.update(frame,item)
  const [left,right]=layer.group.children
  const l=left.position.clone(),r=right.position.clone(),bore=right.geometry.attributes.position.array.slice()
  const p=frame.positions.slice(),joint=right.joint
  for(let i=0;i<body.jointIds.length;i++){
    if(body.jointIds[i]!==joint)continue
    p[3*i]+=.002;p[3*i+1]-=.00035;p[3*i+2]+=.003
  }
  const expected=r.clone().add(new Vector3(.002,-.00035,0))
  for(let i=0;i<2;i++){
    layer.update({...frame,positions:p},item)
    assert.ok(left.position.distanceTo(l)<1e-9)
    assert.ok(right.position.distanceTo(expected)<1e-9)
    assert.deepEqual(right.geometry.attributes.position.array,bore)
  }
  layer.update(frame,item)
  assert.deepEqual(right.position,r)
  layer.dispose()
})

test('toe band tilt mirrors across feet and recuts the bore in the shadow projection frame',()=>{
  const {body,frame}=fixture()
  // Mirror the joint basis so the local dorsal direction points up on both feet.
  const right=body.jointNames.indexOf('indextoe_01_r')
  new Quaternion(0,0,1,0).toArray(frame.rotations,right*4)
  const item=createGarment('silverRing',{side:'both'})
  const layer=createLayer(body,item,frame,0,()=>frame)
  const fit=item.regions.whole.fit
  delete fit.inclination
  layer.update(frame,item)
  const snapshot=()=>layer.group.children.map(mesh=>mesh.geometry.attributes.position.array.slice())
  const legacy=snapshot()
  fit.inclination=0
  layer.update(frame,item)
  assert.deepEqual(snapshot(),legacy)
  for(const angle of [-15,10]){
    editRegion(item,'whole','fit','inclination',angle)
    layer.update(frame,item)
    for(const mesh of layer.group.children){
      const left=mesh.userData.side==='left'
      const matrix=mesh.projection.clone().invert().premultiply(mesh.matrix)
      const axis=new Vector3().setFromMatrixColumn(matrix,1).normalize()
      const expected=(left?1:-1)*angle*Math.PI/180
      assert.ok(Math.abs(Math.atan2(axis.x,axis.z)-expected)<1e-7)
      const pos=mesh.geometry.attributes.position
      for(let i=24;i<pos.count;i+=32){
        const p=new Vector3().fromBufferAttribute(pos,i).applyQuaternion(mesh.quaternion)
        const radius=(left?8:10)+fit.clearance
        assert.ok(Math.abs(1000*Math.hypot(p.x,p.y)-radius)<.12)
      }
    }
  }
  layer.dispose()
})

test('toe band tilt defaults to zero on legacy items and survives wardrobe and accessory copies',()=>{
  const wardrobe=createWardrobe()
  const item=addGarment(wardrobe,'silverStack')
  delete item.regions.whole.fit.inclination
  const restored=normalizeWardrobe(packWardrobe(wardrobe))
  const ring=restored.items[0]
  assert.equal(ring.regions.whole.fit.inclination,0)
  editRegion(ring,'whole','fit','inclination',90)
  assert.equal(ring.regions.whole.fit.inclination,15)
  editRegion(ring,'whole','fit','inclination',-10.5)
  assert.deepEqual(normalizeWardrobe(packWardrobe(restored)),restored)
  const accessory=structuredClone(ring.accessory)
  accessory.design.fit=ring.regions.whole.fit
  assert.equal(createGarment('accessory',{accessory}).regions.whole.fit.inclination,-10.5)
  assert.equal(createGarment('diamondCuff').regions.whole.fit.inclination,undefined)
})

test('rounding the crown keeps the bore fixed and metal depth is in millimetres',()=>{
  const {body,frame}=fixture()
  const item=createGarment('silverRing',{digit:'index',side:'left'})
  const layer=createLayer(body,item,frame,0,()=>frame)
  function section(roundness,thickness){
    editRegion(item,'whole','fit','roundness',roundness)
    editRegion(item,'whole','fit','thickness',thickness)
    layer.update(frame,item)
    const p=layer.group.children[0].geometry.attributes.position
    const depths=[]
    for(let i=0;i<p.count;i+=32){
      const at=j=>1000*Math.hypot(p.getX(i+j),p.getY(i+j))
      depths.push({bore:at(24),crown:at(8),edge:at(4)})
    }
    const average=k=>depths.reduce((n,d)=>n+d[k],0)/depths.length
    return {bore:average('bore'),crown:average('crown'),edge:average('edge')}
  }
  const flat=section(0,1.75),round=section(100,1.75),thick=section(100,2.5)
  assert.ok(round.crown-round.edge>flat.crown-flat.edge+.12)
  assert.ok(Math.abs(round.crown-round.bore-1.75)<.002)
  assert.ok(Math.abs(thick.crown-thick.bore-2.5)<.002)
  assert.ok(Math.abs(thick.bore-flat.bore)<.001)
  layer.dispose()
})

test('different package revisions on the same layer rebuild geometry and contact patterns',()=>{
  const {body,frame}=fixture()
  const item=createGarment('accessory',{side:'left'})
  const layer=createLayer(body,item,frame,0,()=>frame)
  layer.update(frame,item)
  const original=layer.group.children[0],key=layer.group.accessoryKey
  const updated=structuredClone(item)
  updated.accessory.version++
  updated.accessory.design.paths.push({points:[[-24,0],[0,22],[24,0]],width:5})
  layer.update(frame,updated)
  const mesh=layer.group.children[0]
  assert.notEqual(layer.group.accessoryKey,key)
  assert.notEqual(mesh,original)
  assert.equal(original.parent,null)
  assert.ok(mesh.geometry.attributes.position.count>original.geometry.attributes.position.count)
  assert.ok(mesh.geometry.attributes.position.array.every(Number.isFinite))
  layer.update(frame,structuredClone(updated))
  assert.equal(layer.group.children[0],mesh)
  layer.dispose()
})

test('band shadow is optional, clamps on edit, and persists in wardrobe and accessory copies',()=>{
  const wardrobe=createWardrobe()
  const item=addGarment(wardrobe,'silverStack')
  delete item.regions.whole.fit.bandShadow
  const restored=normalizeWardrobe(packWardrobe(wardrobe))
  const stack=restored.items[0]
  assert.equal(stack.regions.whole.fit.bandShadow,0)
  editRegion(stack,'whole','fit','bandShadow',120)
  assert.equal(stack.regions.whole.fit.bandShadow,100)
  editRegion(stack,'whole','fit','bandShadow',63)
  assert.deepEqual(normalizeWardrobe(packWardrobe(restored)),restored)
  const accessory=structuredClone(stack.accessory)
  accessory.design.fit=stack.regions.whole.fit
  assert.equal(createGarment('accessory',{accessory}).regions.whole.fit.bandShadow,63)
  assert.equal(createGarment('silverRing').regions.whole.fit.bandShadow,undefined)
})

test('skin between close bands sees less light than at a single edge or across a wide gap',()=>{
  const bands=[{y:-15.5,width:24},{y:15.5,width:24}]
  const shadow={height:12,gap:2}
  const center=bandOcclusionAt(bands,0,shadow)
  assert.ok(center>bandOcclusionAt(bands,31,shadow))
  assert.ok(center>bandOcclusionAt(bands.map(b=>({...b,y:b.y*2})),0,shadow))
  assert.ok(center>bandOcclusionAt(bands,0,{...shadow,height:5}))
  assert.ok(bandOcclusionAt(bands,3.5,{...shadow,gap:0})<=1)
})

test('band shading follows both fitted radii without changing geometry or sampling textures',()=>{
  const {body,frame}=fixture()
  const item=createGarment('silverStack',{side:'both'})
  const layer=createLayer(body,item,frame,0,()=>frame)
  const compile=mesh=>{
    const shader={vertexShader:'#include <begin_vertex>',fragmentShader:'#include <opaque_fragment>'}
    mesh.material[0].onBeforeCompile(shader)
    return shader
  }
  layer.update(frame,item)
  const [left,right]=layer.group.children
  const original=left.geometry.attributes.position.array.slice()
  assert.equal(left.geometry.attributes.bandOcclusion,undefined)
  const disabled=compile(left)
  editRegion(item,'whole','fit','bandShadow',100)
  layer.update(frame,item)
  assert.ok(left.bandShadow.height>right.bandShadow.height)
  assert.notEqual(left.bandShadow.key,right.bandShadow.key)
  const cached=left.bandShadow
  layer.update({...frame,rotations:frame.rotations.slice()},item)
  assert.equal(left.bandShadow,cached)
  for(const mesh of [left,right]){
    const shade=mesh.geometry.attributes.bandOcclusion
    assert.ok(shade.normalized)
    assert.ok(shade.getX(8)<shade.getX(0))
    const shader=compile(mesh)
    assert.match(shader.vertexShader,/attribute float bandOcclusion/)
    assert.match(shader.fragmentShader,/vBandOcclusion/)
    assert.doesNotMatch(shader.fragmentShader,/sampler/)
  }
  assert.deepEqual(left.geometry.attributes.position.array,original)
  editRegion(item,'whole','fit','bandShadow',0)
  layer.update(frame,item)
  assert.deepEqual(compile(left),disabled)
  assert.equal(left.bandShadow,null)
  layer.update(frame,createGarment('silverRing',{side:'both'}))
  assert.equal(layer.group.children[0].geometry.attributes.bandOcclusion,undefined)
  layer.dispose()
})

test('cached jewelry shaders keep live uniforms after compiling skin without jewelry',()=>{
  const material=new MeshStandardMaterial()
  const shadows=jewelryShadows(material)
  function compile(){
    const shader={uniforms:{},vertexShader:'#include <begin_vertex>',fragmentShader:'#include <opaque_fragment>'}
    shadows.compile(shader)
    return shader
  }
  material.defines.JEWELRY_SLOTS=4
  const enabled=compile()
  assert.match(enabled.fragmentShader,/uniform sampler2D jewelryMask/)
  shadows.update({children:[]})
  const disabled=compile()
  assert.doesNotMatch(disabled.fragmentShader,/jewelryMask/)
  // A cache hit reuses the enabled program with the latest uniform table.
  for(const key of ['jewelryCount','jewelryRows','jewelryToLocal','jewelryMask']){
    assert.ok(enabled.uniforms[key],key)
    assert.equal(disabled.uniforms[key],enabled.uniforms[key],key)
  }
  material.dispose()
})
