import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {resolveAsset} from '../../../setup/epic-paths.mjs'
import {readEpic} from '../../src/epic/archive.ts'
import {loadPoseSkin} from '../../src/posing/index.ts'
import {digitAngles} from '../../src/extremities/angles.ts'

const bytes=file=>readFileSync(resolveAsset('public/'+file))
const body=await readEpic({bytes:bytes('epic/form-v1.bin')})
body.poseSkin=await loadPoseSkin({bytes:bytes('posing/skin-v1.bin')})

test('opposing keyed spreads and stacked curls share a finite joint budget',()=>{
  const a=digitAngles({left:{toeCurl:100,indextoeMtp:-19,indextoeIp:42,bigtoeSpread:9,indextoeSpread:-7,bigtoeIp:42}})
  assert.equal(a.indextoe_01_l[2],-23)
  assert.equal(a.indextoe_02_l[2],-43)
  assert.equal(a.bigtoe_02_l[2],-60)
  assert.ok(a.indextoe_01_l[1]>a.bigtoe_01_l[1])
})
