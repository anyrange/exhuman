import test from 'node:test'
import assert from 'node:assert/strict'
import {head,pose,rest} from '../support/measure.mjs'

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
