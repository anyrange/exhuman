import test from 'node:test'
import {readFile} from 'node:fs/promises'
import {resolveAsset} from '../../../setup/epic-paths.mjs'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import fingerprints from './makeup-hashes.json' with {type:'json'}
import characters from '../../src/portrait/creator-character-data.json' with {type:'json'}
import {checkedMakeup,makeupDefaults,makeupFor,namedMakeup,maskList,makeupTypes,hasMakeup,shiftFoundation} from '../../src/portrait/makeup.ts'
import {decodeMask} from '../../src/portrait/makeup-material.ts'
import {normalizeProject} from '../../src/app/storage.ts'
import {project} from '../../src/app/models.ts'
test('User makeup layers survive a project round trip without stock characters',()=>{
  assert.deepEqual(characters,{})
  assert.deepEqual(checkedMakeup(),makeupDefaults)
  assert.equal(namedMakeup('asian'),null)
  const s=project('asian')
  const m=checkedMakeup({Eyes:{Type:'SoftSmokey'},Blush:{Type:'LowSweep'},Lips:{Type:'Cupid'}})
  s.look.creatorMakeup=m;s.look.makeupBase=s.look.skin
  assert.ok(hasMakeup(m))
  assert.deepEqual(maskList(m),['SoftSmokey','LowSweep','Cupid'])
  assert.deepEqual(normalizeProject(JSON.parse(JSON.stringify(s))).look.creatorMakeup,m)
})
test('HSV swatches, custom colors and skin-dependent palette follow the source index',()=>{
  const c=[.6,.4,.2,1]
  const approximate=(a,b)=>a.forEach((v,i)=>assert.ok(Math.abs(v-b[i])<1e-7))
  approximate(shiftFoundation(c,9),c)
  approximate(shiftFoundation(c,0),[.72,.444,.168,1])
  approximate(shiftFoundation(c,0,0,.17),[.804,.536,.268,1])
  const palette=Array.from({length:35},(_,i)=>JSON.stringify(shiftFoundation(c,i)))
  assert.equal(new Set(palette).size,35)
  const m=checkedMakeup({Foundation:{bApplyFoundation:true,PresetIndex:2}})
  const look={skin:'#e3b098',creatorMakeup:m,makeupBase:'#ebb69f'}
  assert.notDeepEqual(makeupFor(look).Foundation.Color,m.Foundation.Color)
  m.Foundation.PresetIndex=-1
  assert.deepEqual(makeupFor(look).Foundation.Color,m.Foundation.Color)
})
test('Malformed makeup values cannot address unlisted textures or invalid factors',()=>{
  for(const entry of [{Lips:{Type:'../file'}},{Blush:{Type:null}},{Eyes:{PrimaryColor:[1,0,0]}},{Eyes:{Opacity:13}},{Foundation:{PresetIndex:35}},{Foundation:{bApplyFoundation:1}}]){
    assert.throws(()=>checkedMakeup(entry),/Invalid makeup/)
  }
})
test('All 16 source masks match the packed UE textures, including the empty PandaSmudge secondary',async()=>{
  const masks=['Foundation',...Object.values(makeupTypes).flat().filter(k=>k!=='None')]
  const digests=new Set()
  for(const id of masks){
    const {data,size,channels}=await decodeMask(id,await readFile(resolveAsset('public/epic/makeup/'+id+'.bin')))
    assert.equal(size,makeupTypes.Blush.includes(id)?4096:id==='Foundation'?1024:2048)
    assert.equal(data.length,size*size*channels)
    for(let i=0;i<channels;i++){
      let max=0,min=255
      for(let k=i;k<data.length;k+=channels){max=Math.max(max,data[k]);min=Math.min(min,data[k])}
      if(id==='PandaSmudge'&&i===1)assert.equal(max,0)
      else assert.ok(max>10&&min===0,id+' mask '+i)
    }
    const hash=createHash('sha256').update(data).digest('hex')
    assert.equal(hash,fingerprints[id],id)
    digests.add(hash)
  }
  assert.equal(digests.size,16)
})

test('the left eye can have its own colors, and only the eyes',()=>{
  const blue=[.1,.3,.7,1]
  const m=checkedMakeup({Eyes:{Type:'SoftSmokey',LeftPrimaryColor:blue}})
  assert.deepEqual(m.Eyes.LeftPrimaryColor,blue)
  assert.ok(!('LeftSecondaryColor' in m.Eyes))
  assert.deepEqual(checkedMakeup(m),m)
  assert.ok(!('LeftPrimaryColor' in checkedMakeup({Lips:{LeftPrimaryColor:blue}}).Lips))
  assert.throws(()=>checkedMakeup({Eyes:{LeftPrimaryColor:[2,0,0,1]}}),/LeftPrimaryColor/)
})
