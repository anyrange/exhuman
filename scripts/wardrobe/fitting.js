import * as T from 'three'
import {loadEpic} from '../../src/epic/index.js'
import {loadPoseSkin} from '../../src/posing/skin.js'
import {createWardrobe} from '../../src/wardrobe/index.js'
import {createFigure} from '../../src/studio/figure.js'
import {studioLook} from '../../src/studio/fabric.js'
import {makeLight} from '../../src/studio/rig-light.js'
import {loadEpicPresets} from '../../src/presets/epic.js'

const poseSkin=await loadPoseSkin({bytes:await (await fetch('/posing/skin-v1.bin')).arrayBuffer()})
const model=await loadEpic({bytes:await (await fetch('/epic/form-v1.bin')).arrayBuffer(),poseSkin})
const native=location.pathname.includes('/native-')
const catalog=native?await loadEpicPresets(model):null
if(native){
 await model.enableReference()
 await model.enableHead({bytes:await (await fetch('/head/model-v1.bin')).arrayBuffer()})
}
const stage=new T.Scene()
stage.background=new T.Color('#d7d7dc')
const gl=new T.WebGLRenderer({antialias:true,preserveDrawingBuffer:true})
gl.setSize(innerWidth,innerHeight)
gl.shadowMap.enabled=true
gl.shadowMap.type=T.PCFSoftShadowMap
document.body.appendChild(gl.domElement)
const camera=new T.PerspectiveCamera(25,innerWidth/innerHeight,.016,15)
const studio=location.pathname.endsWith('studio.html')
const figure=studio?await createFigure(model):null
const cloth=figure?.wardrobe||createWardrobe(model)
stage.add(figure?.group||cloth.group)
if(studio){
 stage.background=new T.Color('#29303d')
 makeLight(stage)
}else{
const light=new T.HemisphereLight(0xfffaff,0xffede8,1.53)
stage.add(light)
function sun(x,y,z,power,col){
 const l=new T.DirectionalLight(col,power)
 l.position.set(x,y,z)
 l.target.position.y=.944
 stage.add(l,l.target)
 return l
}
const key=sun(-2.6,4,3,2.15,0xfff2e5)
key.castShadow=true
key.shadow.mapSize.set(2048,2048)
Object.assign(key.shadow.camera,{left:-.96,right:.96,bottom:-.96,top:.96,near:.1,far:11})
key.shadow.normalBias=.0014
key.shadow.bias=-.00008
sun(1,2,-2,2.8,0xf4f5ff)
sun(3,1,1,.45,0xe1eaff)
}

// Keep a continuous opaque athletic suit on the complete test mannequin.
const outfit=new T.BufferGeometry()
outfit.setIndex(new T.BufferAttribute(model.triangles,1))
const tint=new Float32Array(model.anchor.length),c=new T.Color()
for(let i=0;i<tint.length;i+=3){
 const y=model.anchor[i+1]
 c.set(y>1.039?'#757180':y>.708?'#282535':'#565360').toArray(tint,i)
}
outfit.setAttribute('color',new T.BufferAttribute(tint,3))
const suit=new T.Mesh(outfit,new T.MeshStandardMaterial({vertexColors:true,roughness:.65}))
suit.castShadow=suit.receiveShadow=true
if(!studio)stage.add(suit)

window.fitWardrobe=(preset='asian',pose='study',angle=0,pitch=.04,radius=3.21,focus=.005,outer='warmup',bottom='trousers',head='scarf',fit=0,length=0,shade='studio',top='#554e65',shorts='#2f303e',trim='#d6b99a',scarfColor='#6b3e4b')=>{
 const entry=catalog?.get(preset)
 const m=model.evaluate({},pose,{
   source:entry?.id||preset,
   prior:entry?.prior,sourceRaw:entry?.raw,
   reference:native,
   head:native?{preset:entry?.faceId||'neutral'}:undefined
 })
 outfit.setAttribute('position',new T.BufferAttribute(m.positions,3))
 outfit.setAttribute('normal',new T.BufferAttribute(m.normals,3))
 outfit.computeBoundingSphere()
 const look={...studioLook,clothing:true,skirt:false,outer,bottom,head,outerFit:fit,bottomFit:fit,bottomLength:length,top,shorts,trim,shade,scarfColor}
 if(studio)figure.update(m,look)
 else cloth.update(m,look)
 const origin=new T.Vector3(0,m.stature*.00465+focus,0)
 camera.position.copy(origin).add(new T.Vector3(Math.sin(angle)*radius,pitch*radius,Math.cos(angle)*radius))
 camera.lookAt(origin)
 gl.render(stage,camera)
 return gl.info.render.triangles
}
window.checkWardrobe=async()=>{
 const {GLTFExporter}=await import('three/addons/exporters/GLTFExporter.js')
 async function exportCheck(){
   const glb=await new GLTFExporter().parseAsync(cloth.group,{binary:true})
   const bytes=new DataView(glb)
   const doc=JSON.parse(new TextDecoder().decode(new Uint8Array(glb,20,bytes.getUint32(12,true))))
   for(const mesh of doc.meshes)for(const face of mesh.primitives){
     for(const id of ['POSITION','NORMAL','TEXCOORD_0','JOINTS_0','WEIGHTS_0'])
       if(face.attributes[id]===undefined)throw Error('Missing export attribute '+id)
   }
   return {bytes:glb.byteLength,meshes:doc.meshes.length,images:doc.images?.length||0}
 }
 const stock=await exportCheck()
 const lower=cloth.group.children[0]
 const bytes=await new GLTFExporter().parseAsync(lower,{binary:true})
 const imported=await cloth.importGLB(bytes,{slot:'bottom',fit:'auto'})
 window.fitWardrobe('asian','study',.27,.04,3.5,.01,'warmup','custom','scarf')
 const rebound=await exportCheck()
 cloth.removeImport('bottom')
 return {stock,imported,rebound}
}
