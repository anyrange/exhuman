import {test} from 'node:test'
import assert from 'node:assert/strict'
import {estimated,pinned} from '../../src/app/fit-targets.ts'
import {profileField} from '../../src/survey/profile.ts'
import {applyParts} from '../../src/app/preset-parts.ts'
import {project} from '../../src/app/models.ts'

test('profile offsets follow anatomy, respect limits and separate surface from joint edits',()=>{
  const data={jointNames:['thigh_l','calf_l','neck_01']}
  const rest={joints:[0,.95,0,0,.5,0,0,1.5,0]}
  const field=profileField(data,rest,{waistDepth:100,thighDepth:-12,seatBlend:7,shoulderDepth:4})
  assert.ok(Math.abs(field(1049,0,0,.1,1,true)-22)<.02)
  assert.ok(Math.abs(field(752,0,0,.1,.75,true)+12)<.02)
  assert.equal(field(1350,0,1,.35,1.35,true),4)
  const rear=joint=>field(815,-100,0,.1,.8,joint)
  assert.ok(Math.abs(rear(true)-rear(false)-7)<.01)
  assert.equal(profileField(data,rest,{}),undefined)
})

test('body replacement carries its own auto targets and head replacement leaves them alone',()=>{
  const a=project(),b=project()
  a.targets={17:31}
  b.targets={17:31}
  b.fitTargets={17:31}
  assert.ok(estimated(applyParts(a,b,'body'),17))
  assert.ok(pinned(applyParts(b,a,'body'),17))
  assert.ok(estimated(applyParts(b,a,'head'),17))
})
