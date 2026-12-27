import test from 'node:test'
import assert from 'node:assert/strict'
import {Bone,BufferAttribute,BufferGeometry,DataTexture,Group,Mesh,MeshPhysicalMaterial,MeshStandardMaterial,PlaneGeometry,SRGBColorSpace,Skeleton,SkinnedMesh,Vector3} from 'three'
import {N} from '../../src/hair-studio/curves.ts'
import {groomShell} from '../../src/hair-studio/locks/game-shell.ts'
import {colorsInVertices} from '../../src/rig/game-materials.ts'
import {replaceFaceHair} from '../../src/rig/solid-face-hair.ts'

/** Every edge of a closed surface belongs to two triangles, once in each direction. */
function assertClosed({index}){
  const edges=new Set()
  for(let i=0;i<index.count;i+=3)for(let k=0;k<3;k++){
    const key=index.getX(i+k)+'>'+index.getX(i+(k+1)%3)
    assert.ok(!edges.has(key),'an edge is used twice in one direction')
    edges.add(key)
  }
  for(const key of edges)assert.ok(edges.has(key.split('>').reverse().join('>')),'an edge is open')
}
function volumeOf({index,attributes:{position}}){
  const [a,b,c]=[0,1,2].map(()=>new Vector3())
  let sum=0
  for(let i=0;i<index.count;i+=3){
    for(const [k,p] of [a,b,c].entries())p.fromBufferAttribute(position,index.getX(i+k))
    sum+=a.dot(b.cross(c))/6
  }
  return sum
}

/** A curtain of straight fibers: one dense lock, and a single layer beside it. */
function curtain(){
  const out=[]
  const fiber=(x,z,length)=>{for(let j=0;j<N;j++)out.push(x,1.7-length*j/(N-1),z)}
  for(let i=0;i<60;i++)for(let k=0;k<8;k++)fiber(i*.0008,k*.001,.2)
  for(let i=0;i<60;i++)fiber(.05+i*.0012,0,.12)
  return {out:Float32Array.from(out)}
}

test('the hair shell is closed, faces out, and keeps thin layers and ends',()=>{
  const shell=groomShell(curtain())
  assertClosed(shell)
  assert.ok(volumeOf(shell)>0)
  shell.computeBoundingBox()
  const {min,max}=shell.boundingBox
  assert.ok(min.y<1.505&&max.y>1.698,'the ends are there')
  assert.ok(max.x>.115,'the single layer is there')
})
test('a shell needs hair',()=>assert.throws(()=>groomShell({out:new Float32Array()}),/too thin/))

function strips(rows,hairs,{alpha}={}){
  const position=[],index=[],color=[]
  for(const {root,tip} of hairs)for(let k=0;k<rows;k++){
    const p=new Vector3(...root).lerp(new Vector3(...tip),k/(rows-1)),v=position.length/3
    position.push(p.x-.00005,p.y,p.z,p.x+.00005,p.y,p.z)
    if(alpha)color.push(.5,.5,.5,1,.5,.5,.5,1)
    if(k)index.push(v-2,v-1,v,v-1,v+1,v)
  }
  const geometry=new BufferGeometry(),count=position.length/3
  geometry.setAttribute('position',new BufferAttribute(Float32Array.from(position),3))
  if(alpha)geometry.setAttribute('color',new BufferAttribute(Float32Array.from(color),4))
  geometry.setIndex(index)
  geometry.setAttribute('skinIndex',new BufferAttribute(new Uint16Array(4*count),4))
  geometry.setAttribute('skinWeight',new BufferAttribute(Float32Array.from({length:4*count},(_,i)=>+(i%4===0)),4))
  // Only the left eye (+X) blinks.
  const blink=new BufferAttribute(new Float32Array(3*count),3)
  blink.name='eyeBlinkLeft'
  for(let i=0;i<count;i++)if(geometry.attributes.position.getX(i)>0)blink.setY(i,-.01)
  geometry.morphAttributes.position=[blink]
  geometry.morphTargetsRelative=true
  return geometry
}
const row=(count,hair)=>[-1,1].flatMap(side=>Array.from({length:count},(_,i)=>hair(side*(.02+.03*i/(count-1)))))
function face(){
  const out=new Group(),bone=new Bone(),skeleton=new Skeleton([bone])
  const upper=row(40,x=>({root:[x,1.61,.1],tip:[x,1.614,.108]})),lower=row(40,x=>({root:[x,1.6,.1],tip:[x,1.597,.104]}))
  const add=(name,geometry)=>{
    const mesh=new SkinnedMesh(geometry,new MeshStandardMaterial({color:'#804020'}))
    mesh.name=name
    out.add(mesh)
    mesh.bind(skeleton)
  }
  add('Individual brow hairs',strips(7,row(60,x=>({root:[x,1.63,.1],tip:[x+.002,1.636,.101]})),{alpha:true}))
  add('Articulated lashes',strips(11,[...upper,...lower]))
  return {out,upperLashes:[...upper.map(()=>true),...lower.map(()=>false)]}
}

test('solid brows and lashes are closed and blink with the hairs they replace',()=>{
  const {out,upperLashes}=face()
  replaceFaceHair(out,{mode:'solid',upperLashes})
  assert.deepEqual(out.children.map(({name})=>name),['Solid brows','Solid lashes'])
  for(const {geometry,material} of out.children){
    assertClosed(geometry)
    assert.ok(volumeOf(geometry)>0)
    assert.equal(material.transparent,false)
    const {position}=geometry.attributes,[blink]=geometry.morphAttributes.position
    assert.equal(blink.name,'eyeBlinkLeft')
    for(let i=0;i<position.count;i++)assert.ok(Math.abs(blink.getY(i)-(position.getX(i)>0?-.01:0))<1e-6)
  }
  const lashes=out.children[1].geometry
  lashes.computeBoundingBox()
  assert.ok(lashes.boundingBox.max.y>1.612&&lashes.boundingBox.min.y<1.6)
  assert.ok(out.children[0].material.color.r<new MeshStandardMaterial({color:'#804020'}).color.r,'vertex colours count')
})
test('brows and lashes can be left out, and picture lashes have no solid form',()=>{
  const {out}=face()
  replaceFaceHair(out,{mode:'none'})
  assert.equal(out.children.length,0)
  const card=new Mesh(new PlaneGeometry(),new MeshStandardMaterial())
  card.name='Eyelash cards'
  out.add(card)
  assert.throws(()=>replaceFaceHair(out,{mode:'solid'}),/lashes\.set/)
})

test('without pictures, skin keeps its colours in the vertices and cloth has one colour',()=>{
  // Red on the left, black on the right.
  const map=new DataTexture(new Uint8Array([255,0,0,255,0,0,0,255]),2,1)
  map.colorSpace=SRGBColorSpace
  const skin=new Mesh(new PlaneGeometry(),new MeshPhysicalMaterial({map,normalMap:map,metalnessMap:map,metalness:1}))
  const cloth=new Mesh(new PlaneGeometry(),new MeshStandardMaterial({map,color:'#ffffff'}))
  cloth.userData.exhumanGarment={id:'1'}
  const card=new Mesh(new PlaneGeometry(),new MeshStandardMaterial({map,transparent:true}))
  const lens=new Mesh(new PlaneGeometry(),new MeshStandardMaterial({transparent:true,opacity:.3}))
  const source=skin.material
  const out=new Group().add(skin,cloth,card,lens)
  colorsInVertices(out)
  assert.deepEqual(out.children,[skin,cloth,lens])
  for(const {geometry,material} of out.children){
    assert.equal(geometry.attributes.uv,undefined)
    assert.ok(!Object.values(material).some(value=>value?.isTexture))
  }
  assert.deepEqual([...skin.geometry.attributes.color.array],[1,0,0,0,0,0,1,0,0,0,0,0])
  assert.equal(skin.material.metalness,0)
  assert.equal(cloth.geometry.attributes.color,undefined)
  assert.ok(Math.abs(cloth.material.color.r-.5)<1e-6&&!cloth.material.color.g)
  assert.equal(lens.material.opacity,.3)
  assert.equal(source.map,map,'the live material is left alone')
})
