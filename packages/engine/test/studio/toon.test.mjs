import test from 'node:test'
import assert from 'node:assert/strict'
import {BoxGeometry,Group,Mesh,MeshStandardMaterial,PerspectiveCamera,Scene,Vector2} from 'three'
import {N} from '../../src/hair-studio/curves.ts'
import {toonStage} from '../../src/studio/toon.ts'

const toon={style:'toon',shade:'studio',hairColor:'#203050'}
const shader=()=>({uniforms:{},vertexShader:'',fragmentShader:'void main(){\n#include <opaque_fragment>\n}'})

function stage(){
  const scene=new Scene(),group=new Group(),head=new Group(),root=new Group()
  const mesh=new Mesh(new BoxGeometry(),new MeshStandardMaterial())
  const shirt=new Mesh(new BoxGeometry(),new MeshStandardMaterial())
  shirt.material.onBeforeCompile=s=>{s.fragmentShader='uniform float weave;\n'+s.fragmentShader}
  shirt.material.customProgramCacheKey=()=>'shirt'
  const eye=new Mesh(new BoxGeometry(),new MeshStandardMaterial({name:'Cornea and iris'}))
  const lace=new Mesh(new BoxGeometry(),new MeshStandardMaterial({transparent:true}))
  const out=[]
  for(let i=0;i<60;i++)for(let k=0;k<8;k++)for(let j=0;j<N;j++)out.push(i*.0008,1.7-.2*j/(N-1),k*.001)
  head.position.y=.1
  scene.add(group.add(mesh,shirt,eye,lace,head.add(root)))
  scene.updateMatrixWorld(true)
  const figure={group,mesh,studio:{root,view:{fibers:{out:Float32Array.from(out)}}}}
  const drawing=toonStage(scene),camera=new PerspectiveCamera(),size=new Vector2(600,1000)
  return {scene,figure,mesh,shirt,eye,lace,root,drawing,draw:look=>drawing.begin(figure,look,camera,size),
    layer:scene.getObjectByName('Toon')}
}

test('a realistic look changes nothing',()=>{
  const {draw,shirt,layer}=stage(),{version}=shirt.material
  assert.equal(draw({...toon,style:undefined}),false)
  assert.equal(draw({...toon,shade:'clay'}),false)
  assert.equal(shirt.material.version,version)
  assert.equal(layer.visible,false)
})

test('toon keeps the shader of each material, and gives it back',()=>{
  const {draw,drawing,shirt,mesh,eye}=stage()
  const own=shirt.material.onBeforeCompile
  assert.equal(draw(toon),true)
  drawing.end()
  const patched=shader()
  shirt.material.onBeforeCompile(patched)
  assert.match(patched.fragmentShader,/uniform float weave/)
  assert.match(patched.fragmentShader,/outgoingLight=toon;[^]*#include <opaque_fragment>/)
  assert.ok(patched.uniforms.toonHead)
  const keys=[shirt,mesh,eye].map(({material})=>material.customProgramCacheKey())
  assert.equal(new Set(keys).size,3)
  const {version}=shirt.material
  draw(toon)
  assert.equal(shirt.material.version,version,'a second picture compiles nothing')
  drawing.end()
  draw({...toon,style:undefined})
  assert.equal(shirt.material.onBeforeCompile,own)
  assert.equal(shirt.material.customProgramCacheKey(),'shirt')
  assert.equal(shirt.material.toneMapped,true)
})

test('strands give way to one closed shape only while a picture is drawn',()=>{
  const {draw,drawing,root,layer}=stage()
  draw(toon)
  assert.equal(root.visible,false)
  const hair=layer.children.find(({material})=>material.name==='Drawn hair')
  assert.ok(hair.visible)
  assert.ok(Math.abs(hair.matrixWorld.elements[13]-.1)<1e-9,'the hair follows the head')
  drawing.end()
  assert.equal(root.visible,true)
  const {geometry}=hair
  draw(toon)
  assert.equal(hair.geometry,geometry,'the same hair is not built twice')
  drawing.end()
})

test('solid parts get a line, eyes and lace do not, and removed clothes lose theirs',()=>{
  const {draw,drawing,shirt,layer}=stage()
  const count=()=>layer.children.filter(({visible,material})=>visible&&material.isShaderMaterial).length
  draw(toon)
  drawing.end()
  assert.equal(count(),3,'body, shirt and hair')
  shirt.removeFromParent()
  draw(toon)
  drawing.end()
  assert.equal(count(),2)
  draw({...toon,toonLines:0})
  drawing.end()
  assert.equal(count(),0)
})
