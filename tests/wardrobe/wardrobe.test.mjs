import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {resolveAsset} from '../../services/epic-paths.mjs'
import {loadEpic,presets} from '../../src/epic/index.js'
import {loadPoseSkin} from '../../src/posing/skin.js'
import {createWardrobe,wardrobeItems} from '../../src/wardrobe/index.js'
const file=name=>readFile(resolveAsset('public/'+name))
const body=await loadEpic({bytes:await file('epic/form-v1.bin'),poseSkin:await loadPoseSkin({bytes:await file('posing/skin-v1.bin')})})
const evaluate=(targets={},pose='study')=>body.evaluate({...presets.asian,...targets},pose)
function verify(mesh){
  const {position:p,normal:n,skinIndex:id,skinWeight:w}=mesh.geometry.attributes
  assert.ok(p.array.every(Number.isFinite));assert.ok(n.array.every(Number.isFinite))
  assert.equal(id.array.constructor,Uint16Array);assert.equal(id.itemSize,4)
  assert.equal(id.count,p.count);assert.equal(w.count,p.count)
  for(let i=0;i<p.count;i++){
    let sum=0
    for(let j=0;j<4;j++){
      const weight=w.getComponent(i,j)
      assert.ok(weight>=0 && weight<=1)
      assert.ok(id.getComponent(i,j)<body.jointNames.length)
      sum+=weight
    }
    assert.ok(Math.abs(sum-1)<1e-5)
  }
}

test('Interchangeable stock garments fit poses and clean up when hidden',()=>{
  const wardrobe=createWardrobe(body)
  const styles={head:'scarf',outer:'warmup',bottom:'trousers',top:'#696171',trim:'#b9b7b5',shorts:'#464856'}
  assert.equal(wardrobeItems.bottom.length,3)
  for(const [targets,pose,bottom,length] of [[{},'study','trousers',0],[{7:110},'squat','longskirt',100],[{0:183},'contrapposto','trousers',-100],[{4:62},'stride','longskirt',-50]]){
    const m=evaluate(targets,pose)
    wardrobe.update(m,{...styles,bottom,bottomLength:length})
    assert.equal(wardrobe.group.children.length,3)
    wardrobe.group.traverse(item=>{if(item.isMesh)verify(item)})
  }
  const m=evaluate()
  wardrobe.update(m,{...styles,clothing:false})
  assert.equal(wardrobe.group.visible,false)
  assert.equal(wardrobe.group.children.length,0)
  wardrobe.update(m,{bottom:'longskirt',shade:'wire'})
  assert.equal(wardrobe.group.children.length,1)
  assert.ok(wardrobe.group.children[0].material.wireframe)
  wardrobe.dispose()
  assert.equal(wardrobe.group.children.length,0)
})

// Tiny standalone four-corner fabric swatch, including a name and material.
function sampleGLB(uri,scale){
  const points=new Float32Array([-.08,1.13,.18,.08,1.13,.18,-.08,1.34,.18,.08,1.34,.18])
  const triangles=new Uint16Array([0,1,2,2,1,3])
  const length=points.byteLength+triangles.byteLength
  const doc={asset:{version:'2.0'},scene:0,scenes:[{nodes:[0]}],nodes:[{mesh:0,name:'Sample',scale}],
    meshes:[{primitives:[{attributes:{POSITION:0},indices:1,material:0}]}],
    materials:[{pbrMetallicRoughness:{baseColorFactor:[.4,.3,.22,1]}}],
    accessors:[{bufferView:0,componentType:5126,count:4,type:'VEC3',min:[-.08,1.13,.18],max:[.08,1.34,.18]},
      {bufferView:1,componentType:5123,count:6,type:'SCALAR'}],
    bufferViews:[{buffer:0,byteOffset:0,byteLength:points.byteLength},{buffer:0,byteOffset:points.byteLength,byteLength:triangles.byteLength}],
    buffers:[{byteLength:length,uri}]}
  const text=Buffer.from(JSON.stringify(doc))
  const jsonLength=(text.length+3)&~3
  const out=Buffer.alloc(jsonLength+length+28,32)
  const word=(i,v)=>out.writeUInt32LE(v,i)
  word(0,0x46546c67);word(4,2);word(8,out.length);word(12,jsonLength);word(16,0x4e4f534a)
  text.copy(out,20);word(20+jsonLength,length);word(24+jsonLength,0x004e4942)
  Buffer.from(points.buffer).copy(out,28+jsonLength)
  Buffer.from(triangles.buffer).copy(out,28+jsonLength+points.byteLength)
  return out
}

test('GLB anchor and automatic fits transfer skin data and remain replaceable',async()=>{
  const wardrobe=createWardrobe(body)
  for(const fit of ['anchor','auto']){
    const info=await wardrobe.importGLB(sampleGLB(),{slot:'outer',fit})
    assert.equal(info.meshes,1)
    assert.equal(info.vertices,4)
    wardrobe.update(evaluate(),{outer:'custom'})
    const piece=wardrobe.group.children[0].children[0]
    verify(piece)
    const p=piece.geometry.attributes.position.array.slice()
    wardrobe.update(evaluate({0:182},'stride'),{outer:'custom'})
    assert.notDeepEqual(p,piece.geometry.attributes.position.array)
    await assert.rejects(wardrobe.importGLB(sampleGLB('external.bin')),/Embed/)
    await assert.rejects(wardrobe.importGLB(new Uint8Array(13)),/glb/)
    wardrobe.update(evaluate(),{outer:'custom'})
    assert.equal(wardrobe.group.children[0].children[0],piece)
    wardrobe.removeImport('outer')
    wardrobe.update(evaluate(),{outer:'custom'})
    assert.equal(wardrobe.group.children.length,0)
  }
  wardrobe.dispose()
})

test('Mirrored GLB panels keep outward winding and a removed import cannot return late',async()=>{
  const wardrobe=createWardrobe(body)
  await wardrobe.importGLB(sampleGLB(undefined,[-1,1,1]),{slot:'outer',fit:'anchor'})
  wardrobe.update(evaluate(),{outer:'custom'})
  const geo=wardrobe.group.children[0].children[0].geometry
  assert.deepEqual([...geo.index.array],[0,2,1,2,3,1])
  assert.ok(geo.attributes.position.array instanceof Float32Array)
  let resolve
  const late={arrayBuffer:()=>new Promise(done=>{resolve=done})}
  const pending=wardrobe.importGLB(late,{slot:'outer'})
  wardrobe.removeImport('outer')
  resolve(sampleGLB())
  await assert.rejects(pending,/replaced/)
  wardrobe.update(evaluate(),{outer:'custom'})
  assert.equal(wardrobe.group.children.length,0)
  wardrobe.dispose()
})
