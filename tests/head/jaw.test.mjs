import test from 'node:test'
import assert from 'node:assert/strict'
import {head,rest} from '../../scripts/precision/measure.mjs'
import {anatomy} from '../../src/head/anatomy.js'
import {faceDocument,parseFace} from '../../src/precision/document.js'
const preset='lena'
const cfg=(values)=>({preset,anatomy:{left:values,right:values}})
const base=head.neutral({preset})
test('jaw structure moves dental geometry, contour controls leave it fixed',()=>{
 for(const key of ['Upper jaw','Lower jaw'])for(const {id,structural} of anatomy[key]){
  const d=head.neutral(cfg({[id]:65}))
  assert.notDeepEqual(d.head,base.head,id)
  if(structural){
   assert.notDeepEqual(d.teeth,base.teeth,id)
   assert.notDeepEqual(d.joints,base.joints,id)
  }else assert.deepEqual(d.teeth,base.teeth,id)
  assert.deepEqual(d.eyeLeft,base.eyeLeft,id)
  assert.deepEqual(d.eyeRight,base.eyeRight,id)
 }
})
test('lower bite follows the lower dental driver, independent of upper driver and hinge',()=>{
 const d=head.neutral(cfg({biteDepth:75}))
 const joint=(data,id)=>data.joints.slice(id*3,id*3+3)
 for(const id of [697,698])assert.deepEqual(joint(d,id),joint(base,id))
 assert.notDeepEqual(joint(d,787),joint(base,787))
})
test('joint, dental and face edits survive saving and an open-jaw preview',()=>{
 const input=faceDocument(cfg({biteDepth:25,mandibleDepth:18}))
 input.previewBody='asian'
 input.head.teeth={overbite:.2,spacing:-.1}
 const d=parseFace(JSON.parse(JSON.stringify(input)),head)
 assert.deepEqual(d.head,input.head)
 assert.equal(d.previewBody,'asian')
 const before=head.neutral(d.head)
 const shown=head.apply(rest,{...d.head,expression:'teeth'}).head
 const merged=head.previewPose(d.head)(shown.raw)
 assert.deepEqual(merged.slice(shown.anchor.length,shown.anchor.length+shown.teeth.length),shown.teeth)
 assert.deepEqual(head.neutral(d.head).teeth,before.teeth)
 assert.throws(()=>parseFace(faceDocument(cfg({mandibleDepth:120})),head))
})
