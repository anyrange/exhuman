import {test} from 'node:test'
import assert from 'node:assert/strict'
import {restoreNailPolish,restoreTab} from '../../src/app/reset.js'
import {checkedSkin} from '../../src/skin/creator.js'

test('Feet reset restores shared procedural nail polish without touching other materials',()=>{
  const base={digits:{left:{},right:{}},detail:{},look:{nailColor:'#ffbbcc',nailTint:42,skin:'#ffeedd'}}
  const s=structuredClone(base)
  Object.assign(s.look,{nailColor:'#aa1234',nailTint:90,skin:'#eebb88'})
  restoreTab(s,base,'Feet')
  assert.deepEqual(s.look,{...base.look,skin:'#eebb88'})
})

test('Nails reset restores only Creator toenail color and intensity from the checkpoint',()=>{
  const base={look:{skinSource:'creator',creatorSkin:checkedSkin()}}
  const s=structuredClone(base)
  const skin=s.look.creatorSkin.Skin
  Object.assign(skin,{ToenailTintColor:[1,1,1,1],ToenailTintIntensity:.8,
    FingernailTintIntensity:.4,ToenailRoughness:.2})
  restoreNailPolish(s,base)
  assert.deepEqual(skin,{...base.look.creatorSkin.Skin,FingernailTintIntensity:.4,ToenailRoughness:.2})
  assert.notEqual(skin.ToenailTintColor,base.look.creatorSkin.Skin.ToenailTintColor)
})
