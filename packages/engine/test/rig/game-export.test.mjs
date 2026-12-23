import test from 'node:test'
import assert from 'node:assert/strict'
import {Bone,BufferAttribute,CylinderGeometry,DataTexture,Group,MeshStandardMaterial,PlaneGeometry,Skeleton,SkinnedMesh,Texture} from 'three'
import {garmentBinder} from '../../src/clothing/export.ts'
import {closeReach,visibleSkin} from '../../src/rig/hidden-skin.ts'
import {packSkin,quietExpressions,splitExpressions,standOnGround} from '../../src/rig/game-mesh.ts'
import {gameHair,gameTextures,mergeMaterials} from '../../src/rig/game-materials.ts'
import {levelsOf,simplifierReady,thinGarment} from '../../src/rig/optimize.ts'

/** A limb along Y from 0 to 1, whose weight moves from one bone to the next along it. */
function limb(radius,{from=0,to=1,rows=100}={}){
  const geometry=new CylinderGeometry(radius,radius,to-from,32,rows,true).translate(0,(from+to)/2,0)
  geometry.clearGroups()
  const {count}=geometry.attributes.position,ids=new Uint16Array(count*4),weights=new Float32Array(count*4)
  for(let i=0;i<count;i++){
    const t=geometry.attributes.position.getY(i)
    ids[4*i+1]=1
    weights[4*i]=1-t
    weights[4*i+1]=t
  }
  geometry.setAttribute('skinIndex',new BufferAttribute(ids,4))
  geometry.setAttribute('skinWeight',new BufferAttribute(weights,4))
  return geometry
}
const cloth=(options)=>new MeshStandardMaterial(options)
const cover=(geometry,material=cloth())=>({geometry,material,reach:closeReach})
const heights=(geometry,indices)=>[...indices].map(v=>geometry.attributes.position.getY(v))

function scene(...meshes){
  const out=new Group(),root=new Group(),hips=new Bone(),knee=new Bone()
  hips.position.y=.1
  knee.position.y=.5
  out.add(root.add(hips.add(knee)))
  out.updateMatrixWorld(true)
  const skeleton=new Skeleton([hips,knee])
  for(const mesh of meshes){
    out.add(mesh)
    mesh.bind(skeleton,mesh.matrixWorld)
  }
  return {out,skeleton,hips}
}

test('a close garment bends exactly like the skin under it',()=>{
  const body=limb(.05),sleeve=limb(.052,{from:.2,to:.8,rows:17})
  sleeve.attributes.skinWeight.array.fill(.25)
  garmentBinder(body)(sleeve)
  const {position,skinIndex,skinWeight}=sleeve.attributes
  for(let i=0;i<position.count;i++){
    let second=0
    for(let k=0;k<4;k++)if(skinIndex.getComponent(i,k)===1)second+=skinWeight.getComponent(i,k)
    assert.ok(Math.abs(second-position.getY(i))<1e-4)
  }
})

test('skin under a sleeve goes, with a margin inside both openings',()=>{
  const body=limb(.05)
  const kept=heights(body,visibleSkin(body,[cover(limb(.054,{from:.2,to:.8}))]))
  assert.ok(kept.every(y=>y<.24||y>.76),'the middle is gone')
  for(const y of [.22,.78])assert.ok(kept.some(v=>Math.abs(v-y)<.006),'the margin stays at '+y)
})

test('skin deep in a loose trouser leg goes, and stays where its hem lets a look in',()=>{
  const body=limb(.05,{to:2,rows:200})
  const kept=heights(body,visibleSkin(body,[cover(limb(.075,{to:2}))]))
  assert.ok(kept.every(y=>y<.4||y>1.6))
  assert.ok(kept.some(y=>y>.05&&y<.4))
})

test('skin stays under sheer or distant cloth, and where an expression moves it',()=>{
  const body=limb(.05)
  assert.equal(visibleSkin(body,[]),null)
  assert.equal(visibleSkin(body,[cover(limb(.054),cloth({transparent:true}))]),null)
  assert.equal(visibleSkin(body,[cover(limb(.054),cloth({alphaTest:.5}))]),null)
  assert.equal(visibleSkin(body,[cover(limb(.09,{from:.4,to:.6}))]),null)
  assert.equal(visibleSkin(body,[cover(limb(.12))]),null)
  const {count}=body.attributes.position,delta=new Float32Array(count*3)
  for(let i=0;i<count;i++)if(Math.abs(body.attributes.position.getY(i)-.5)<.05)delta[3*i]=.01
  body.morphAttributes.position=[new BufferAttribute(delta,3)]
  const kept=heights(body,visibleSkin(body,[cover(limb(.054))]))
  assert.ok(kept.some(y=>Math.abs(y-.5)<.01))
})

test('the soles stand at zero and every bone stays in its bind pose',()=>{
  const sole=limb(.05).translate(0,-.025,0),body=limb(.04)
  const {out,skeleton,hips}=scene(new SkinnedMesh(sole),new SkinnedMesh(body))
  assert.ok(Math.abs(standOnGround(out,skeleton,[sole])-.025)<1e-6)
  sole.computeBoundingBox()
  assert.ok(Math.abs(sole.boundingBox.min.y)<1e-6)
  assert.ok(Math.abs(body.attributes.position.getY(0)-1.025)<1e-6)
  assert.ok(Math.abs(hips.position.y-.125)<1e-6)
  for(const [i,bone] of skeleton.bones.entries()){
    const product=bone.matrixWorld.clone().multiply(skeleton.boneInverses[i]).elements
    product.forEach((v,k)=>assert.ok(Math.abs(v-Number(k%5===0))<1e-6))
  }
})

test('expressions stay only on the part they move, and come back for the next level',()=>{
  const geometry=limb(.05),{count}=geometry.attributes.position
  const blink=new Float32Array(count*3),noise=new Float32Array(count*3).fill(1e-6)
  for(let i=0;i<count;i++)if(geometry.attributes.position.getY(i)>.9)blink[3*i]=.01
  geometry.morphAttributes.position=[blink,noise].map((a,i)=>Object.assign(new BufferAttribute(a,3),{name:['blink','noise'][i]}))
  geometry.morphTargetsRelative=true
  const mesh=new SkinnedMesh(geometry,cloth())
  mesh.name='Skin'
  const {out}=scene(mesh),triangles=geometry.index.count
  quietExpressions(out)
  const undo=splitExpressions(out,'Skin')
  const [rest,face]=out.children.filter(o=>o.isSkinnedMesh)
  assert.equal(rest.geometry.morphAttributes.position,undefined)
  assert.deepEqual(Object.keys(face.morphTargetDictionary),['blink'])
  assert.equal(face.name,'Skin face')
  assert.equal(rest.geometry.index.count+face.geometry.index.count,triangles)
  assert.ok(face.geometry.attributes.position.count<count*.2)
  undo()
  assert.deepEqual(out.children.filter(o=>o.isSkinnedMesh),[mesh])
})

test('packed weights still add up to one exactly',()=>{
  const geometry=limb(.05)
  geometry.attributes.skinWeight.array.set([1/3,1/3,1/3,0])
  packSkin(scene(new SkinnedMesh(geometry)).out)
  const {skinIndex,skinWeight}=geometry.attributes
  assert.ok(skinIndex.array instanceof Uint8Array&&skinWeight.array instanceof Uint16Array&&skinWeight.normalized)
  for(let i=0;i<skinWeight.array.length;i+=4)
    assert.equal(skinWeight.array.slice(i,i+4).reduce((a,b)=>a+b),65535)
})

const weave=(value,repeat)=>{
  const texture=new DataTexture(new Uint8Array(16).fill(value),2,2)
  texture.repeat.set(repeat,repeat)
  return texture
}
function shoe(){
  const geometry=limb(.05),{count}=geometry.index
  const materials=[
    cloth({name:'canvas',color:'#ff0000',roughness:.8,map:weave(9,4)}),
    cloth({name:'laces',color:'#00ff00',roughness:.88,map:weave(9,2)}),
    cloth({name:'metal',metalness:1,map:weave(9,4)}),
    cloth({name:'print',roughness:.8,map:weave(7,4)}),
  ]
  materials.forEach((_,i)=>geometry.addGroup(i*count/4,count/4,i))
  return new SkinnedMesh(geometry,materials)
}

test('equal pictures become one, without touching the live materials',()=>{
  const mesh=shoe(),live=mesh.material,{out}=scene(mesh)
  const {dispose}=gameTextures(out,'png')
  assert.equal(new Set(live.map(m=>m.map.source)).size,4)
  assert.equal(new Set(mesh.material.map(m=>m.map.source)).size,2)
  assert.equal(mesh.material[1].map.repeat.x,2)
  dispose()
})

test('large textures without alpha become JPEGs; cut-outs, blends and eyes keep their alpha',()=>{
  const large=()=>new DataTexture(new Uint8Array(300*300*4).fill(100),300,300)
  const make=(name,options)=>Object.assign(new SkinnedMesh(limb(.05),cloth({map:large(),...options})),{name})
  const {out}=scene(make('Fitted body'),make('Left eye'),make('Hair',{transparent:true}),make('Lace',{alphaTest:.5}))
  gameTextures(out,'jpeg')
  const maps=out.children.filter(o=>o.isMesh).map(o=>o.material.map)
  assert.deepEqual(maps.map(m=>m.userData.mimeType),['image/jpeg',undefined,undefined,undefined])
  assert.equal(maps[0].image.data[3],255)
  assert.equal(maps[0].image.data[0],100)
})

test('regions that differ in colour and tiling share one material',()=>{
  const mesh=shoe(),{geometry}=mesh,uv=[...geometry.attributes.uv.array],{out}=scene(mesh)
  gameTextures(out,'png')
  const {material}=mesh,undo=mergeMaterials(out)
  assert.deepEqual(mesh.material.map(m=>m.name),['canvas','metal','print'])
  assert.equal(mesh.geometry.index.count,geometry.index.count)
  const [{start,count}]=mesh.geometry.groups,{color,uv:tiled,position}=mesh.geometry.attributes
  assert.equal(count,geometry.index.count/2)
  assert.ok(Math.abs(mesh.material[0].roughness-.84)<1e-6)
  assert.equal(mesh.material[0].map.repeat.x,1)
  for(const [at,tint,repeat] of [[start,[1,0,0],4],[start+count-1,[0,1,0],2]]){
    const v=mesh.geometry.index.getX(at),was=geometry.index.getX(at)
    assert.deepEqual([color.getX(v),color.getY(v),color.getZ(v)],tint)
    assert.ok(Math.abs(tiled.getX(v)-uv[2*was]*repeat)<1e-5)
    assert.equal(position.getY(v),geometry.attributes.position.getY(was))
  }
  undo()
  assert.equal(mesh.geometry,geometry)
  assert.equal(mesh.material,material)
  assert.deepEqual([...geometry.attributes.uv.array],uv)
})

test('layered hair is a cut-out core and soft edges from the same cards, both counted',async()=>{
  const make=()=>Object.assign(new SkinnedMesh(limb(.05),cloth({transparent:true,map:new Texture()})),{name:'Hair'})
  const looks=out=>out.children.filter(o=>o.isMesh).map(o=>[o.name,o.material.transparent,o.material.alphaTest>0])
  const layered=scene(make()).out
  gameHair(layered,'Hair','layered')
  assert.deepEqual(looks(layered),[['Hair',false,true],['Hair fringe',true,false]])
  const [core,fringe]=layered.children.filter(o=>o.isMesh)
  assert.equal(core.geometry,fringe.geometry)
  const {show}=await levelsOf(layered)
  assert.equal(show(1).trianglesAfter,2*core.geometry.index.count/3)
  const mask=scene(make()).out,blend=scene(make()).out
  gameHair(mask,'Hair','mask')
  gameHair(blend,'Hair','blend')
  assert.deepEqual(looks(mask),[['Hair',false,true]])
  assert.deepEqual(looks(blend),[['Hair',true,false]])
})

test('only a dense garment loses detail, and says how far it moved',async()=>{
  await simplifierReady
  const light=new PlaneGeometry(1,1,20,20),dense=new PlaneGeometry(1,1,200,200)
  assert.equal(thinGarment(light),0)
  assert.equal(light.index.count/3,800)
  assert.ok(thinGarment(dense)<=.00025)
  assert.ok(dense.index.count/3<=30000)
})
