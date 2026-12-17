import test from 'node:test'
import assert from 'node:assert/strict'
import {data,head,pose,rest} from '../../scripts/precision/measure.mjs'
import {faceDocument,parseFace} from '../../src/precision/document.js'

test('smile compression is opt-in, expression dependent and absent from rest DNA',()=>{
 const neutral={preset:'lena'},full={...neutral,smileCompression:100}
 assert.deepEqual(pose(full),pose(neutral))
 assert.deepEqual(head.neutral(full).head,head.neutral(neutral).head)
 for(const smile of [.49,1]){
  const cfg={...full,expression:{smile}},base=pose({...cfg,smileCompression:0}),p=pose(cfg)
  const fitted=head.apply(rest,cfg).head
  assert.deepEqual(head.previewPose(cfg)(fitted.raw).subarray(0,fitted.anchor.length),fitted.anchor)
  let largest=0
  for(let i=0;i<p.length;i++)largest=Math.max(largest,Math.abs(p[i]-base[i]))
  assert(largest>.0003&&largest<.0014)
 }
})
test('unilateral pull moves only its own cheek and round-trips in a face document',()=>{
 const cfg={preset:'lena',rawExpression:{mouthCornerPullL:1},smileCompression:70}
 const doc=faceDocument(cfg)
 assert.equal(parseFace(doc,head).head.smileCompression,70)
 const base=pose({...cfg,smileCompression:0}),p=pose(cfg)
 assert(p.some((v,i)=>v!==base[i]))
 for(let i=0;i<p.length;i++)if(p[i]!==base[i])assert(data.anchor[i-i%3]>0&&i<24049*3)
 for(const bad of [NaN,-1,101,'60'])assert.throws(()=>parseFace(faceDocument({...cfg,smileCompression:bad}),head))
})
