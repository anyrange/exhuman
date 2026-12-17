import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {Quaternion} from 'three'
import {rig} from '../../scripts/qa/shape.mjs'
import {project,calculate} from '../../src/app/models.js'
import {createCorrectives} from '../../src/posing/correctives.js'
import {importBodyDNA,exportBodyDNA,sniffDNA} from '../../src/dna/index.js'
import {directory,descriptor,equalBytes} from '../../src/dna/format.js'
import {readGeometry} from '../../src/dna/geometry.js'
import {assembly} from '../../src/dna/archive.js'

const b=await rig(),tables=await assembly()
const state=project('asian'),base=calculate(b,state)
const clips={}
for(const variant of ['combined','body'])clips[variant]=await exportBodyDNA(b,base,{state,variant})
const layer=(bytes,key)=>directory(bytes).layers.get(key).payload
const peak=(a,b)=>{
  assert.equal(a.length,b.length)
  let e=0
  for(let i=0;i<a.length;i++)e=Math.max(e,Math.abs(a[i]-b[i]))
  return e
}
test('both body variants are native four-mesh DNA with the original control layers',()=>{
  for(const [variant,bytes] of Object.entries(clips)){
    const {version,layers}=directory(bytes)
    assert.equal(version,'2.5')
    assert.equal(layers.size,9)
    assert.equal(descriptor(layer(bytes,'desc')).name,state.name)
    for(const key of ['rbfb','rbfe','twsw','jbmd'])assert.ok(equalBytes(layer(bytes,key),tables[key]))
    const meshes=readGeometry(layer(bytes,'geom'),tables,variant)
    assert.deepEqual(meshes.map(m=>m.positions.length/3),variant==='combined'?[54412,13575,4597,1239]:[30455,7622,3328,985])
    for(let i=0;i<4;i++){
      const {skin,positions,normals}=meshes[i]
      for(let k=0;k<positions.length;k+=3){
        assert.ok(Math.abs(Math.hypot(normals[k],normals[k+1],normals[k+2])-1)<2e-6)
        const v=k/3,a=skin.offsets[v],z=skin.offsets[v+1]
        assert.ok(z-a>0&&z-a<=tables.limits[i])
        let sum=0
        for(let j=a;j<z;j++)sum+=skin.weights[j]
        assert.ok(Math.abs(sum-1)<1e-6)
      }
    }
  }
})
test('each separate LOD is the official subset with identical seam normals and weights',()=>{
  const full=readGeometry(layer(clips.combined,'geom'),tables,'combined')
  const body=readGeometry(layer(clips.body,'geom'),tables,'body')
  for(let lod=0;lod<4;lod++){
    const a=full[lod],c=body[lod],ids=tables['bodyIndex'+lod]
    for(let v=0;v<ids.length;v++){
      const i=ids[v]
      for(let j=0;j<3;j++){
        assert.equal(a.positions[3*i+j],c.positions[3*v+j])
        assert.equal(a.normals[3*i+j],c.normals[3*v+j])
      }
      const x=a.skin.offsets[i],y=c.skin.offsets[v]
      assert.equal(a.skin.offsets[i+1]-x,c.skin.offsets[v+1]-y)
      for(let z=0;z<a.skin.offsets[i+1]-x;z++){
        assert.equal(a.skin.weights[x+z],c.skin.weights[y+z])
        assert.equal(a.skin.jointIds[x+z],c.skin.jointIds[y+z])
      }
    }
  }
})
test('editor file restores the complete skeleton and project state through File and typed-array views',async()=>{
  for(const [variant,bytes]of Object.entries(clips)){
    const padding=new Uint8Array(bytes.length+33)
    padding.set(bytes,17)
    const source=variant==='combined'?new File([bytes],'shape.dna'):padding.subarray(17,17+bytes.length)
    assert.equal(await sniffDNA(source),variant)
    const d=await importBodyDNA(b,source)
    assert.deepEqual(d.state,state)
    assert.equal(d.exactFit,true)
    assert.equal(d.info.variant,variant)
    assert.equal(d.info.joints,342)
    assert.ok(peak(d.restJoints,base.restJoints)<1e-6)
    assert.ok(peak(d.restRotations,base.restRotations)<1e-6)
    assert.ok(peak(d.restPositions,base.restPositions)<1e-6)
    const editor={...b,evaluate:d.evaluate}
    const m=calculate(editor,d.state)
    assert.ok(equalBytes(await exportBodyDNA(editor,m,{state:d.state,variant}),bytes))
    const changed=calculate(editor,{...state,targets:{4:70}})
    assert.ok(Math.abs(changed.values[4]-70)<1)
    assert.ok(peak(changed.restPositions,d.restPositions)>.003)
  }
})
test('native-only DNA retains external morphology and weights when reposed, including digit edits',async()=>{
  const m=b.evaluate({},'a',{source:'asian'})
  const bytes=await exportBodyDNA(b,m,{includeMetadata:false,name:'Native'})
  assert.equal(descriptor(layer(bytes,'desc')).meta.size,0)
  const loaded=await importBodyDNA(b,bytes)
  assert.equal(loaded.state,null)
  assert.equal(loaded.prior.length,b.fitter.fitter.D)
  assert.ok(peak(loaded.restPositions,m.restPositions)<2e-7)
  const plain=loaded.evaluate({},'a').positions.slice()
  const posed=loaded.evaluate({},'a',{digits:{grip:90,toeLift:60}})
  assert.ok(peak(plain,posed.positions)>.005)
  const saved=await exportBodyDNA(b,posed,{name:'Native',includeMetadata:false})
  assert.ok(equalBytes(saved,bytes))
  const edited=loaded.evaluate({},'a',{digits:{thumbWidth:10}})
  assert.ok(peak(edited.restPositions,loaded.restPositions)>.0001)
  const changed=await exportBodyDNA(b,edited,{name:'Native',includeMetadata:false})
  assert.ok(!equalBytes(layer(saved,'geom'),layer(changed,'geom')))
})
test('a viewport pose does not get baked into neutral joints or garment-independent vertices',async()=>{
  const a=await exportBodyDNA(b,calculate(b,{...state,pose:'a'}),{includeMetadata:false})
  const c=await exportBodyDNA(b,calculate(b,{...state,pose:'stride'}),{includeMetadata:false})
  assert.ok(equalBytes(a,c))
  const other=await exportBodyDNA(b,b.evaluate({},'a',{source:'neutral'}))
  assert.ok(!equalBytes(layer(a,'bhvr'),layer(other,'bhvr')))
  assert.ok(!equalBytes(layer(a,'defn'),layer(other,'defn')))
})
test('rejects corrupt input before allocating attacker-controlled vectors',async()=>{
  const source=clips.combined
  for(const invalid of [new Uint8Array(0),new Uint8Array(34*1024*1024),new Uint8Array([1,2,3]),source.subarray(0,source.length-1)]){
    await assert.rejects(importBodyDNA(b,invalid),/Body DNA/)
  }
  const cases=[
    (view)=>view.setUint32(7,0xffffffff),
    (view)=>view.setUint32(19,6),
    (view)=>view.setUint32(35,view.getUint32(19)),
    (view,bytes)=>view.setUint32(layer(bytes,'geom').byteOffset+8,0xffffffff),
    (view,bytes)=>view.setFloat32(layer(bytes,'geom').byteOffset+12,NaN),
    (view,bytes)=>view.setFloat32(layer(bytes,'defn').byteOffset+layer(bytes,'defn').length-4,Infinity),
    (view,bytes)=>view.setUint32(layer(bytes,'geom').byteOffset+8+12*54412+12,0),
    (view,bytes)=>view.setUint16(layer(bytes,'bhvr').byteOffset+38,1),
    (view,bytes)=>view.setUint16(layer(bytes,'rbfb').byteOffset+40,65535)
  ]
  for(const corrupt of cases){
    const copy=source.slice()
    corrupt(new DataView(copy.buffer),copy)
    await assert.rejects(importBodyDNA(b,copy),/Body DNA/)
  }
  await assert.rejects(exportBodyDNA({...b,engine:'momentum'},base),/MetaHuman/)
})
test('stale metadata cannot overwrite modified native geometry',async()=>{
  const copy=clips.combined.slice()
  const view=new DataView(copy.buffer),offset=layer(copy,'geom').byteOffset+12
  view.setFloat32(offset,view.getFloat32(offset)+.03)
  const result=await importBodyDNA(b,copy)
  assert.equal(result.state,null)
  assert.ok(Math.abs(result.restPositions[0]-base.restPositions[0]-.0003)<1e-6)
})
test('Float32 swing and weighted quaternion corrections match the native ankle and thigh regression fixture',()=>{
  const fixture=JSON.parse(readFileSync(new URL('pose.json',import.meta.url)))
  const d=new Float64Array(342*9),q=b.jointNames.map(()=>new Quaternion())
  for(const [id,angles]of Object.entries(fixture.inputs))d.set(angles,9*b.jointNames.indexOf(id)+3)
  createCorrectives().evaluate(d,q,fixture.globals,true)
  for(const [name,native]of Object.entries(fixture.outputs)){
    const id=b.jointNames.indexOf(name)
    assert.ok(q[id].normalize().angleTo(new Quaternion().fromArray(native,3).normalize())*180/Math.PI<.001,name+' rotation')
    for(let i=0;i<3;i++)assert.ok(Math.abs(1000*d[9*id+i]-10*native[i])<.001,name+' translation')
  }
})
