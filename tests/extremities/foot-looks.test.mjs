import test from 'node:test'
import assert from 'node:assert/strict'
import {veinLooks,applyVeinLook,surfaceLooks,applyFootLook,copyFootSurface,resetFootSurface} from '../../src/app/foot-detail-panel.js'
import {sourceFootDetail,checkedFootDetail} from '../../src/extremities/foot-detail.js'

test('all three foot looks survive validation and preserve the side-specific vascular offsets',()=>{
  const state={look:{skin:'#a37756',shade:'clay'}}
  assert.equal(surfaceLooks.length,3)
  for(const {values} of surfaceLooks){
    for(const side of ['left','right']){
      applyFootLook(state,side,values)
      const actual=state.look.footDetail[side]
      assert.deepEqual(checkedFootDetail(state.look.footDetail)[side],actual)
      assert.equal(actual.trunk,sourceFootDetail[side].trunk)
      assert.equal(actual.arch,sourceFootDetail[side].arch)
    }
    assert.equal(state.look.shade,'studio')
    assert.equal(state.look.skin,'#a37756')
  }
  const [defined,soft,warm]=surfaceLooks.map(look=>look.values)
  assert.ok(defined.tendon>soft.tendon&&defined.veinRelief>soft.veinRelief)
  assert.ok(warm.tipWarmth>soft.tipWarmth&&warm.soleWarmth>soft.soleWarmth)
})

test('surface changes, copy and reset keep separate settings and preserve inactive sides',()=>{
  const state={look:{}}
  applyFootLook(state,'left',surfaceLooks[0].values)
  const origin={state:structuredClone(state)}
  assert.equal(state.look.footDetail.right,undefined)
  copyFootSurface(state,'left','right')
  state.look.footDetail.right.pattern=12
  assert.equal(state.look.footDetail.left.pattern,surfaceLooks[0].values.pattern)
  applyFootLook(state,'left',surfaceLooks[1].values)
  resetFootSurface({side:'left',origin},state)
  assert.deepEqual(state.look.footDetail.left,origin.state.look.footDetail.left)
  assert.notEqual(state.look.footDetail.left,origin.state.look.footDetail.left)
  assert.equal(state.look.footDetail.right.pattern,12)
  resetFootSurface({side:'both',origin},state)
  assert.deepEqual(state,origin.state)
  resetFootSurface({side:'both',origin:{state:{look:{}}}},state)
  assert.equal(state.look.footDetail,undefined)
})

test('vein styles preserve personal offsets, skin settings and the opposite foot',()=>{
  const s={look:{skin:'#997462',footDetail:structuredClone(sourceFootDetail)}}
  Object.assign(s.look.footDetail.left,{trunk:7,arch:-6,lightness:-28,knuckleWarmth:51})
  const before=structuredClone(s.look)
  assert.equal(new Set(veinLooks.map(v=>v.values.pattern)).size,3)
  for(const {values} of veinLooks){
    applyVeinLook(s,'left',values)
    const expected={...before.footDetail.left}
    for(const name of ['veins','width','pattern','branches','veinColor','veinRelief'])expected[name]=values[name]
    assert.deepEqual(checkedFootDetail(s.look.footDetail),{...before.footDetail,left:expected})
    assert.equal(s.look.skin,before.skin)
  }
})
