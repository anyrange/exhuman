import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {resolveAsset} from '../../services/epic-paths.mjs'
import {clips,readClip} from '../../src/motion/clip.js'
import {faceCSV,faceCSVTemplate,sequenceCatalog,sequencePair,sequenceInfo,templateIds} from '../../src/motion/sequences.js'

const get=async id=>readClip(id,await readFile(resolveAsset('public/motion/'+id+'.fmo')))
test('The specific list references the exact primary and secondary templates',async()=>{
 assert.deepEqual(Object.keys(clips),templateIds)
 assert.equal(templateIds.length,1)
 for(const id of templateIds){
  const original=await get(id)
  for(const key of ['face','body']){
   const indexed=sequenceCatalog[id][key]
   assert.equal(!!indexed,!!original[key])
   if(indexed)for(const field of ['asset','sha1','frames','fps'])assert.equal(indexed[field],original[key][field])
  }
  const pair=await sequencePair(id,id,null,async()=>original)
  for(const k of ['fps','length','frames'])assert.equal(pair[k],original[k])
  const sample=pair.sampler(),same=original.sampler()
  for(const t of [0,.437*pair.length,pair.length]){
    const ref=same(t),test=sample(t)
    assert.deepEqual(test.raw,ref.raw)
    if(pair.body)for(const kind of ['rotations','translations','scales'])assert.deepEqual(test[kind],ref[kind])
  }
 }
})
test('Body sets the duration and the face can use the original keys beyond its former pairing',async()=>{
 const body=await get('Idle'),face=body
 const cached=()=>body
 const a=await sequencePair('Idle','Idle',null,cached)
 assert.equal(a.length,body.length)
 const b=await sequencePair('','Idle',null,cached)
 assert.equal(b.length,(face.face.frames-1)/face.face.fps)
 assert.ok(b.length>face.length)
 const x=a.sampler(),y=b.sampler(),z=body.sampler()
 for(const t of [1.87,b.length,35]){
   assert.deepEqual(x(t).rotations,z(t).rotations)
   assert.deepEqual(x(t).raw,y(t).raw)
 }
 const bodyOnly=await sequencePair('Idle','',null,cached)
 assert.equal(bodyOnly.sampler()(4).raw.some(Boolean),false)
 assert.equal(sequenceInfo('absent',''),null)
 assert.equal(sequenceInfo('absent','Idle').frames,body.face.frames)
})
test('CSV supports sparse channel order, uneven spacing, file duration, and validated package round trips',async()=>{
 const names=['browDownL','jawOpen','jawRight']
 const source=faceCSV('time,CTRL_expressions_jawOpen,browDownL\n0,0,.8\n.2,.5,0\n.88,1,.1',names)
 const p=await sequencePair('','input',new Map([['input',source]]))
 const sample=p.sampler()
 assert.equal(p.length,.88)
 assert.equal(sample(.1).raw[1],.25);assert.equal(sample(.54).raw[1],.75)
 assert.equal(sample(1).raw[1],1)
 assert.equal(sample(.3).raw[2],0)
 const template=faceCSV(faceCSVTemplate(names),names)
 assert.equal(template.clip.sampler()(.4).raw[1],Math.fround(.32))
 for(const csv of ['x,y\n0,0\n1,0','time,jawOpen\n0,1\n0,1','time,x\n0,0\n1,1',
  'time,jawOpen\n1,0\n2,1','time,jawOpen\n0,1\n1,2','time,jawOpen\n0,1\n1,',
  'time,jawOpen,jawOpen\n0,1,0\n1,1,0','time,jawOpen\n0,0\n1,NaN']){
  assert.throws(()=>faceCSV(csv,names))
 }
})
