import test from 'node:test'
import assert from 'node:assert/strict'
import {turnaround} from '../../scripts/hair-studio/turnaround.mjs'

test('front-only preview preserves a textured key and uses the image endpoint',()=>{
  const plan=turnaround({views:['front']})
  assert.equal(plan.previewOnly,true)
  assert.equal(plan.endpoint,'/v3/generation/image-to-model')
  assert.ok(plan.body.input&&!plan.body.inputs)
  assert.equal(plan.body.texture,true)
  assert.equal(plan.body.export_uv,true)
  assert.equal(plan.body.texture_alignment,'original_image')
  assert.ok(!('geometry_quality' in plan.body))
  assert.ok(plan.body.face_limit<=50000)
  assert.match(plan.prompts[0].prompt,/opaque uniform light gray/)
})

test('turnaround holds the front fixed and references it for each additional camera',()=>{
  const plan=turnaround({sideSlot:'left'})
  const base=turnaround({views:['front']})
  assert.deepEqual(plan.prompts[0],base.prompts[0])
  assert.deepEqual(plan.prompts.slice(1).map(p=>p.references[0]),['approved-front','approved-front'])
  assert.match(plan.prompts[1].prompt,/LEFT ear.*screen left/)
  assert.equal(plan.endpoint,'/v3/generation/multiview-to-model')
  assert.deepEqual(plan.body.inputs.flatMap(Object.keys),['front','left','back'])
  const {inputs,...multi}=plan.body
  const {input,...single}=base.body
  assert.deepEqual(multi,single)
})

test('view labels are explicit, reversible and unique',()=>{
  assert.throws(()=>turnaround(),/slot/)
  assert.throws(()=>turnaround({views:['back']}),/front/)
  assert.throws(()=>turnaround({views:['front','front']}),/distinct/)
  assert.throws(()=>turnaround({views:['front','other']}),/distinct/)
  const plan=turnaround({sideSlot:'right',views:['front','wearerLeft','back','wearerRight'],key:'magenta',style:'Emerald bob'})
  assert.deepEqual(plan.body.inputs.flatMap(Object.keys),['front','right','back','left'])
  assert.ok(plan.prompts.every(p=>p.prompt.includes('Emerald bob')&&p.prompt.includes('magenta')&&!p.prompt.includes('Soft black')))
})
