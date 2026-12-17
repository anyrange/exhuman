import * as T from 'three'
import {loadEpic,presets} from '../../src/epic/index.js'
import {loadPoseSkin} from '../../src/posing/skin.js'
import {createSkirt} from '../../src/skirt/index.js'

const poseSkin=await loadPoseSkin({bytes:await (await fetch('/posing/skin-v1.bin')).arrayBuffer()})
const model=await loadEpic({bytes:await (await fetch('/epic/form-v1.bin')).arrayBuffer(),poseSkin})
const stage=new T.Scene()
stage.background=new T.Color('#d7d7dc')
const gl=new T.WebGLRenderer({antialias:true,preserveDrawingBuffer:true})
gl.setSize(innerWidth,innerHeight)
gl.shadowMap.enabled=true
gl.shadowMap.type=T.PCFSoftShadowMap
document.body.appendChild(gl.domElement)
const camera=new T.PerspectiveCamera(25,innerWidth/innerHeight,.016,15)
const cloth=createSkirt(model)
stage.add(cloth.group)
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
stage.add(suit)
window.fitSkirt=(preset='asian',pose='study',angle=0,pitch=.08,radius=1.52,focus=0,length=0,mode='studio',color='#343441',trim='#a6a3aa')=>{
 const m=model.evaluate(presets[preset],pose)
 outfit.setAttribute('position',new T.BufferAttribute(m.positions,3))
 outfit.setAttribute('normal',new T.BufferAttribute(m.normals,3))
 outfit.computeBoundingSphere()
 cloth.update(m,{length,color:new T.Color(color),trim:new T.Color(trim),mode})
 const origin=cloth.group.children[0].geometry.boundingBox.getCenter(new T.Vector3())
 origin.y+=focus
 camera.position.copy(origin).add(new T.Vector3(Math.sin(angle)*radius,pitch*radius,Math.cos(angle)*radius))
 camera.lookAt(origin)
 gl.render(stage,camera)
 return gl.info.render.triangles
}
window.exportSkirt=async()=>{
 const {GLTFExporter}=await import('three/addons/exporters/GLTFExporter.js')
 const binary=await new GLTFExporter().parseAsync(cloth.group,{binary:true})
 const bytes=new DataView(binary)
 if(bytes.getUint32(0,true)!==0x46546c67)throw Error('Invalid GLB header')
 const doc=JSON.parse(new TextDecoder().decode(new Uint8Array(binary,20,bytes.getUint32(12,true))))
 const mesh=doc.meshes[0].primitives[0]
 const mat=doc.materials[mesh.material]
 for(const key of ['POSITION','NORMAL','COLOR_0','TEXCOORD_0','JOINTS_0','WEIGHTS_0']){
   if(mesh.attributes[key]==null)throw Error('Missing '+key)
 }
 if(!mat.normalTexture||!mat.pbrMetallicRoughness.baseColorTexture||doc.images.length<2)throw Error('Missing fabric')
 return {bytes:binary.byteLength,vertices:doc.accessors[mesh.attributes.POSITION].count,images:doc.images.length,attributes:Object.keys(mesh.attributes)}
}
