import test from 'node:test'
import assert from 'node:assert/strict'
import {readWig} from '../../src/hair-studio/import.ts'

// A synthetic half sphere over the skull, in metres.
function dome(rows=8,columns=16){
  const positions=[],indices=[]
  for(let r=0;r<=rows;r++)for(let c=0;c<columns;c++){
    const a=r/rows*Math.PI/2+.05,b=c/columns*Math.PI*2
    positions.push(.1*Math.sin(a)*Math.cos(b),1.61+.13*Math.cos(a),.12*Math.sin(a)*Math.sin(b))
  }
  for(let r=0;r<rows;r++)for(let c=0;c<columns;c++){
    const i=r*columns+c,j=r*columns+(c+1)%columns
    indices.push(i,i+columns,j,j,i+columns,j+columns)
  }
  return {positions:new Float32Array(positions),indices:new Uint32Array(indices)}
}

// Write a wig as a GLB in metres. The rigged file follows Blender's export
// of an FBX rig. The hair node sits under an armature that is turned a
// quarter and scaled to centimetres, and its one joint cancels both.
function wigGLB(rigged){
  const {positions,indices}=dome()
  const count=positions.length/3
  const doc={asset:{version:'2.0'},scene:0,scenes:[{nodes:[0]}],nodes:[{name:'Hair',mesh:0}],
    meshes:[{primitives:[{attributes:{POSITION:0},indices:1}]}],
    accessors:[{bufferView:0,componentType:5126,count,type:'VEC3',min:[-1,0,-1],max:[1,2,1]},
      {bufferView:1,componentType:5125,count:indices.length,type:'SCALAR'}]}
  const parts=[positions,indices]
  if(rigged){
    doc.scenes[0].nodes=[1]
    doc.nodes[0].skin=0
    doc.nodes.push({name:'Armature',rotation:[Math.SQRT1_2,0,0,Math.SQRT1_2],scale:[.01,.01,.01],children:[0,2]},{name:'Head'})
    doc.skins=[{joints:[2],inverseBindMatrices:2}]
    doc.meshes[0].primitives[0].attributes.JOINTS_0=3
    doc.meshes[0].primitives[0].attributes.WEIGHTS_0=4
    doc.accessors.push({bufferView:2,componentType:5126,count:1,type:'MAT4'},
      {bufferView:3,componentType:5121,count,type:'VEC4'},{bufferView:4,componentType:5126,count,type:'VEC4'})
    const weights=new Float32Array(count*4)
    for(let k=0;k<weights.length;k+=4)weights[k]=1
    parts.push(new Float32Array([100,0,0,0,0,0,-100,0,0,100,0,0,0,0,0,1]),new Uint8Array(count*4),weights)
  }
  let length=0
  doc.bufferViews=parts.map(part=>{
    const view={buffer:0,byteOffset:length,byteLength:part.byteLength}
    length+=part.byteLength
    return view
  })
  doc.buffers=[{byteLength:length}]
  const text=Buffer.from(JSON.stringify(doc))
  const jsonLength=(text.length+3)&~3
  const out=Buffer.alloc(jsonLength+length+28,32)
  const word=(i,v)=>out.writeUInt32LE(v,i)
  word(0,0x46546c67);word(4,2);word(8,out.length);word(12,jsonLength);word(16,0x4e4f534a)
  text.copy(out,20);word(20+jsonLength,length);word(24+jsonLength,0x004e4942)
  for(const [i,part] of parts.entries())Buffer.from(part.buffer).copy(out,28+jsonLength+doc.bufferViews[i].byteOffset)
  return new File([out],'wig.glb')
}
test('a wig skinned to a turned, centimetre armature imports as a viewer shows it',async()=>{
  const plain=await readWig(wigGLB(false)),rigged=await readWig(wigGLB(true))
  assert.deepEqual(rigged.indices,plain.indices)
  assert.ok(plain.positions.every((x,i)=>Math.abs(x-rigged.positions[i])<1e-5))
  assert.deepEqual(rigged.fit,plain.fit)
})
