import test from 'node:test'
import assert from 'node:assert/strict'
import {namedSkin,checkedSkin} from '../src/skin/creator.js'
import presets from '../src/skin/creator-presets.json' with {type:'json'}
import {project} from '../src/app/models.js'
import {normalizeProject} from '../src/app/storage.js'
import {rig} from '../scripts/qa/shape.mjs'
import {loadEpicPresets} from '../src/presets/epic.js'
test('Skin settings survive reopen independently of stock identities',async()=>{
 const lib=await loadEpicPresets(await rig())
 assert.deepEqual(presets,{})
 assert.equal(namedSkin('asian'),null)
 const state=project('asian')
 state.look.creatorSkin=checkedSkin({Skin:{FaceTextureIndex:31,U:.62}})
 state.look.skinSource='creator'
 const saved=normalizeProject(JSON.parse(JSON.stringify(state)),lib)
 assert.deepEqual(saved.look.creatorSkin,state.look.creatorSkin)
 delete state.look.creatorSkin;delete state.look.skinSource
 state.look.skin='#eb9060'
 const old=normalizeProject(state,lib)
 assert.equal(old.look.creatorSkin,undefined)
 assert.equal(old.look.skin,'#eb9060')
})
test('Invalid dimensions, indices, masks, colors, accents and roughness fail before accessing texture data',()=>{
 for(const bad of [{resolution:4096},{Skin:{FaceTextureIndex:154}},{Skin:{BodyTextureIndex:2.7}},{Skin:{Roughness:0}},
  {Skin:{U:NaN}},{Skin:{PalmCavityDarkness:.51}},{Skin:{FingernailTintColor:[255,0,0,1]}},{Accents:{Nose:{Lightness:2}}},
  {Accents:[]},{Freckles:{Mask:'1'}},{Freckles:{Strength:-1}}])assert.throws(()=>checkedSkin(bad))
})
