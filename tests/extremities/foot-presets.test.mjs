import test from 'node:test'
import assert from 'node:assert/strict'
import {captureFeet,validateFeet,applyFeet,sameFeet} from '../../src/extremities/foot-presets.js'
import {builtInFeet} from '../../src/content/foot-presets.js'
import {project} from '../../src/app/models.js'
import {normalizeProject} from '../../src/app/storage.js'

const source=()=>({
  digits:{
    toePacking:30,bigtoeWidth:6,wristFlex:17,
    left:{bigtoeWidth:0,littletoeIp:0,middletoePulpBias:-4,toePlateTint:33,toePlateBlue:156,
      ankleFlex:7,grip:24,relax:{enabled:true,curl:[4,3,2,1,0],tip:33}},
    right:{indextoeLength:9,thumbIp:6}
  },
  look:{footDetail:{left:{veins:81,pressure:12}},nailColor:'#ab1213'}
})

test('the library promotes three distinct portable identities with per-foot color and articulation',()=>{
  assert.deepEqual(builtInFeet.map(item=>item.id),['defined-instep','soft-porcelain','forefoot-contact'])
  for(const {id,identity} of builtInFeet){
    assert.deepEqual(validateFeet(identity),identity)
    const {digits,detail}=identity.right
    assert.equal(digits.toeCompliance,100)
    assert.equal(digits.toePlates,100)
    assert.ok(digits.toePlateTint>0&&digits.toePlateRed>0)
    assert.ok(digits.indextoeLength!==digits.bigtoeLength)
    assert.ok(detail.cushion>0)
    if(id==='defined-instep'){
      // Neutral contact shading at the nail. A red rim is intentional
      // only on the softer looks.
      assert.equal(detail.cuticleWarmth,0)
      assert.ok(detail.nailOcclusion>0&&digits.toePlateContact>0)
      assert.ok(detail.toeOcclusion>0&&detail.lateralChannel>0)
      assert.ok(digits.indextoeJointHeight>0&&digits.indextoeJointShift<0)
      assert.ok(digits.indextoeNailSeat>0&&digits.middletoeNailSeat>0)
    }else assert.ok(detail.cuticleWarmth>0)
    assert.equal(Object.hasOwn(digits,'ankleFlex'),false)
    assert.equal(Object.hasOwn(digits,'ballFlex'),false)
  }
})

test('one side mirrors onto either foot while two sides preserve independent styles across reload',()=>{
  const original=source()
  const left=captureFeet(original,'left')
  assert.deepEqual(left.left,left.right)
  assert.notEqual(left.left.relax.curl,left.right.relax.curl)
  assert.equal(left.right.digits.bigtoeWidth,0)
  assert.equal(left.right.digits.toePacking,30)
  assert.equal(left.right.digits.wristFlex,undefined)
  assert.equal(left.right.digits.grip,undefined)
  const pair=captureFeet(original)
  assert.equal(pair.right.digits.bigtoeWidth,6)
  assert.equal(pair.right.detail,null)
  const s=normalizeProject(project('asian'))
  for(const identity of [left,pair,...builtInFeet.map(item=>item.identity)]){
    applyFeet(s,identity)
    assert.equal(sameFeet(s,identity),true)
    const reload=normalizeProject(JSON.parse(JSON.stringify(s)))
    assert.deepEqual(captureFeet(reload),identity)
    assert.equal(sameFeet(reload,identity),true)
  }
})

test('switching only the right foot preserves body, global style, opposite foot and all rig animation',()=>{
  const state=source()
  state.name='Recipient'
  state.pose='seated'
  state.angles={calf_r:[10,0,11],bigtoe_02_r:[0,1,2]}
  state.detail={feet:8,ankles:4,length:1,instep:3}
  state.attachments={body:{id:'private'}}
  state.look.skinLibrary='procedural'
  state.look.shade='flat'
  Object.assign(state.digits.right,{ankleTurn:24,ballFlex:12,archFlex:3,indextoeLength:-7})
  const before=structuredClone(state)
  const preset=builtInFeet[1].identity
  assert.equal(applyFeet(state,preset,'right'),state)
  assert.equal(sameFeet(state,preset,'right'),true)
  assert.equal(sameFeet(state,preset,'left'),false)
  const expected=structuredClone(before)
  delete expected.digits.right.indextoeLength
  Object.assign(expected.digits.right,preset.right.digits,{relax:preset.right.relax})
  expected.look.footDetail.right=preset.right.detail
  assert.deepEqual(state,expected)
  const clone=structuredClone(preset)
  state.digits.right.relax.curl[1]=0
  state.look.footDetail.right.veins=2
  assert.deepEqual(preset,clone)
})

test('keeping the toe pose preserves existing joint bends and spread while replacing anatomy and contact',()=>{
  const state=source(),preset=builtInFeet[2].identity
  state.digits.left.toeFan=26
  const options={pose:false}
  applyFeet(state,preset,'left',options)
  assert.equal(state.digits.left.toeFan,26)
  assert.equal(state.digits.left.littletoeIp,0)
  assert.equal(state.digits.left.middletoeMtp,undefined)
  assert.equal(state.digits.left.toeCompliance,100)
  assert.equal(state.digits.left.padCompression,preset.left.digits.padCompression)
  assert.equal(sameFeet(state,preset,'left',options),true)
  assert.equal(sameFeet(state,preset,'left'),false)
})

test('preserves authored zero bends, clears stale details and overrides inherited controls without touching the other side',()=>{
  const s=source()
  const free=captureFeet({digits:{right:{}}},'right')
  applyFeet(s,free,'left')
  assert.equal(s.look.footDetail,undefined)
  assert.equal(s.digits.left.toePacking,0)
  assert.equal(s.digits.toePacking,30)
  assert.equal(s.digits.left.littletoeIp,undefined)
  assert.equal(sameFeet(s,free,'left'),true)
  s.digits.left.littletoeIp=0
  assert.equal(sameFeet(s,free,'left'),false)
  const locked=captureFeet(s,'left')
  delete s.digits.left.littletoeIp
  assert.equal(sameFeet(s,locked,'left'),false)
  applyFeet(s,locked,'right')
  assert.equal(s.digits.right.littletoeIp,0)
})

test('rejects unsafe or unrelated settings before writing either side and bounds numeric inputs',()=>{
  const state=source(),before=structuredClone(state)
  const identity=captureFeet(state)
  for(const alter of [
    p=>p.version++,p=>p.right=null,p=>p.look={},p=>p.right.digits=new Map(),p=>p.right.digits.grip=100,
    p=>p.right.digits.ankleRoll=12,p=>p.right.digits.toePacking=Infinity,
    p=>p.left.relax.curl.pop(),p=>p.left.relax.enabled='true',p=>p.left.detail.skin='red'
  ]){
    const broken=structuredClone(identity)
    alter(broken)
    assert.throws(()=>applyFeet(state,broken))
    assert.deepEqual(state,before)
  }
  assert.throws(()=>applyFeet(state,identity,'all'))
  identity.left.digits.bigtoeWidth=300
  identity.left.detail.veins=-50
  const safe=validateFeet(identity)
  assert.equal(safe.left.digits.bigtoeWidth,20)
  assert.equal(safe.left.detail.veins,0)
  assert.equal(identity.left.digits.bigtoeWidth,300)
})
