import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {resolveAsset} from '../../services/epic-paths.mjs'
import {readBodyState,writeBodyState,readFaceState,writeFaceState,stateType} from '../../src/state/binary.js'
import {importCreatorBody,exportCreatorBody} from '../../src/state/body.js'
import {importCreatorFace,exportCreatorFace} from '../../src/state/face.js'
import {loadEpic} from '../../src/epic/index.js'
import {calculate,project} from '../../src/app/models.js'
import {reconstruct} from '../../src/presets/epic.js'
// Build the legacy archive versions from a local editable character.
const fixture=await loadEpic({bytes:readFileSync(resolveAsset('public/epic/form-v1.bin'))})
await fixture.enableReference()
await fixture.enableHead({bytes:readFileSync(resolveAsset('public/head/model-v1.bin'))})
const local=project('asian')
const body=writeBodyState({...readBodyState(await exportCreatorBody(fixture,local,null,x=>calculate(fixture,x))),version:14})
const face=writeFaceState({...readFaceState(await exportCreatorFace(fixture,local.head,calculate(fixture,local).restPositions)),version:2})
const diff=(a,b,scale=1)=>a.reduce((d,x,i)=>Math.max(d,Math.abs(x-b[i]*scale)),0)
for(const [type,bytes,read,write,v] of [['body',body,readBodyState,writeBodyState,15],['face',face,readFaceState,writeFaceState,3]]){
 test('Creator '+type+' archives round-trip, upgrade and reject invalid records',()=>{
  assert.equal(stateType(bytes),type)
  const s=read(bytes)
  assert.equal(s.version,v-1)
  assert.ok(Buffer.from(bytes).equals(write(s)))
  const next=write({...s,version:v})
  assert.equal(next.length,bytes.length+1)
  assert.deepEqual(read(next),{...s,version:v})
  for(const i of [0,1,8,124,1024,bytes.length-1])assert.throws(()=>read(bytes.subarray(0,i)))
  const malformed=bytes.slice()
  malformed[4]=100
  assert.throws(()=>read(malformed))
  assert.throws(()=>read(new Uint8Array([...bytes.subarray(0,32),1])))
  const plus=new Uint8Array(bytes.length+1)
  plus.set(bytes)
  assert.throws(()=>read(plus),/trailing/)
  if(type==='face'){
    assert.throws(()=>write({...s,markers:[1,1]}))
    assert.throws(()=>write({...s,markers:[24049]}))
    s.patches[2].offsets[14]=NaN
  }else{
    assert.throws(()=>write({...s,targets:[['Height',160],['Height',174]]}))
    assert.throws(()=>write({...s,locks:[580]}))
    s.positions[484]=NaN
  }
  assert.throws(()=>write(s))
 })
}
test('An edited body and face reopen separately and retain their archive details',async()=>{
 const b=await loadEpic({bytes:readFileSync(resolveAsset('public/epic/form-v1.bin'))})
 await b.enableReference()
 const h=await b.enableHead({bytes:readFileSync(resolveAsset('public/head/model-v1.bin'))})
 const s=project('asian')
 s.targets={0:155,4:64}
 s.pose='a'
 s.head.values.faceWidth=37
 s.head.scale=1.01
 s.head.symmetry=false
 s.head.removed=[h.markers(s.head)[0].vertex]
 const m=calculate(b,s),f=h.neutral(s.head)
 const bodyFile=await exportCreatorBody(b,s,null,x=>calculate(b,x))
 const faceFile=await exportCreatorFace(b,s.head,m.restPositions)
 const saved=readBodyState(bodyFile)
 const raw=b.native.archiveRaw(saved.gui.slice(0,444))
 const rebuilt=reconstruct(b,raw,saved)
 assert(diff(rebuilt.positions,saved.positions)*10<.001)
 assert(diff(rebuilt.restJoints,saved.joints,.01)*1000<.001)
 const parsed=await importCreatorBody(b,bodyFile)
 const input=await importCreatorFace(b,faceFile)
 const restored={...project('neutral'),pose:'a',head:input.head,targets:parsed.savedTargets,sourceRaw:Array.from(parsed.raw),solved:Array.from(parsed.raw),prior:parsed.prior}
 const fit=x=>calculate({...b,evaluate:parsed.evaluate},x)
 const next=fit(restored)
 assert.equal(h.markers(restored.head).length,h.markers(s.head).length)
 assert.equal(restored.head.symmetry,false)
 assert.equal(restored.targets[0],155)
 assert.equal(restored.targets[4],64)
 assert(diff(m.restPositions,next.restPositions)*1000<.002)
 assert(diff(m.restJoints,next.restJoints)*1000<.001)
 assert(diff(h.neutral(input.head).modelVertices,f.modelVertices)*10<.001)
 assert(Buffer.from(bodyFile).equals(await exportCreatorBody(b,restored,parsed,fit,bodyFile)))
 assert(Buffer.from(faceFile).equals(await exportCreatorFace(b,restored.head,next.restPositions,faceFile)))
})
