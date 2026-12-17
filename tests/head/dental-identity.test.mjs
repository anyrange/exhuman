import test from 'node:test'
import assert from 'node:assert/strict'
import {data,head,rest} from '../../scripts/precision/measure.mjs'
import {faceDocument,parseFace} from '../../src/precision/document.js'
import {project} from '../../src/app/models.js'
import {normalizeProject} from '../../src/app/storage.js'
import {captureFace,useFace} from '../../src/app/face-recipe.js'
import {HEAD} from '../../src/head/archive.js'
import {poseFromFit} from '../../src/head/index.js'
import {setDentalPreset,dentalPresets,smileControls,crownControls} from '../../src/head/dental-identity.js'

const face={preset:'lena'}
const show=cfg=>head.apply(rest,{...face,...cfg}).head
const max=(a,b)=>a.reduce((m,x,i)=>Math.max(m,Math.abs(x-b[i])),0)

test('crown detail is opt-in, deterministic and isolated to dental geometry',()=>{
  const base=head.neutral(face)
  const fit=teeth=>head.neutral({...face,teeth})
  assert.deepEqual(fit({seed:78}).teeth,base.teeth)
  for(const {id} of crownControls.slice(0,3)){
    const changed=fit({[id]:1})
    assert.deepEqual(changed.head,base.head)
    assert.deepEqual(changed.joints,base.joints)
    const d=max(changed.teeth,base.teeth)
    assert.ok(d>.03&&d<.16,id+' '+d)
  }
  const a=fit({irregularity:1,seed:7}),b=fit({irregularity:1,seed:8})
  assert.ok(max(a.teeth,b.teeth)>.03)
  assert.deepEqual(a.teeth,fit({irregularity:1,seed:7}).teeth)
  const model={teeth:{overjet:-.3,variant:3,jawOpen:.5,wear:.44}}
  for(const name of Object.keys(dentalPresets)){
    setDentalPreset(model,name)
    assert.equal(model.teeth.overjet,-.3)
    assert.equal(model.teeth.wear,.44)
    assert.equal(model.teeth.jawOpen,.5)
    assert.equal(model.teeth.variant,undefined)
    assert.ok(fit(model.teeth).teeth.every(Number.isFinite))
  }
})
test('smile identity follows the expression, leaving rest and the upper teeth fixed',()=>{
  const smileStyle=Object.fromEntries(smileControls.map(({id})=>[id,.7]))
  const base=show({})
  assert.deepEqual(show({smileStyle}).anchor,base.anchor)
  const stock=show({expression:'smile'})
  for(const {id} of smileControls){
    const changed=show({expression:'smile',smileStyle:{[id]:1}})
    assert.ok(max(changed.anchor,stock.anchor)>.0001,id)
    assert.deepEqual(changed.raw,stock.raw)
  }
  const {skinOffsets,skinIds,jointNames}=head.binding(face)
  const upper=jointNames.indexOf('FACIAL_C_TeethUpper')
  for(const expression of ['smile','laugh']){
    const low=show({expression,smileStyle:{gumExposure:-1}})
    const high=show({expression,smileStyle:{gumExposure:1}})
    let count=0
    for(let i=0;i<low.teeth.length;i+=3){
      // Exclude the tongue and soft tissue shared with the moving lower jaw.
      const v=HEAD+i/3,start=skinOffsets[v]
      if(skinOffsets[v+1]!==start+1||skinIds[start]!==upper)continue
      count++
      assert.deepEqual(high.teeth.subarray(i,i+3),low.teeth.subarray(i,i+3))
    }
    assert.ok(count>1500)
    assert.ok(high.anchor[12104*3+1]-low.anchor[12104*3+1]>.003)
  }
})
test('motion worker and viewport apply the same smile once, including during a blink',()=>{
  const cfg={...face,teeth:{irregularity:.75,seed:17,frontPair:.41,roundness:.38},smileStyle:{gumExposure:1,width:.52,asymmetry:.3}}
  const pose=poseFromFit(head.motionTables(),data.anchor,cfg,head.previewState(cfg))
  for(const blink of [0,.8,1]){
    const shown=show({...cfg,expression:{blink,smile:.87,upperLip:.25}})
    const raw=shown.raw.slice(),result=pose(raw)
    assert.deepEqual(raw,shown.raw)
    assert.deepEqual(result.subarray(0,shown.anchor.length),shown.anchor)
    assert.deepEqual(result.subarray(shown.anchor.length,shown.anchor.length+shown.teeth.length),shown.teeth)
  }
})
test('face, project and face library preserve color, shape and smile separately from pose',()=>{
  const s=project('asian')
  s.head.teeth={irregularity:.48,seed:43,frontPair:.65,roundness:-.3}
  s.head.smileStyle={gumExposure:.85,asymmetry:-.4}
  s.look.creatorDental={Whiteness:.67,GumTone:-.24,GumColor:[.9,.8,.7,1]}
  const doc=faceDocument(s.head,s.look)
  const copy=parseFace(JSON.parse(JSON.stringify(doc)),head)
  const restored=normalizeProject(JSON.parse(JSON.stringify(s)))
  const other=project('neutral')
  other.head.expression={blink:.7}
  useFace(other,captureFace(restored))
  for(const obj of [copy,restored,other]){
    assert.deepEqual(obj.head.teeth,s.head.teeth)
    assert.deepEqual(obj.head.smileStyle,s.head.smileStyle)
    assert.deepEqual(obj.look.creatorDental,doc.look.creatorDental)
  }
  assert.deepEqual(other.head.expression,{blink:.7})
  for(const [field,id,bad] of [[doc.head.teeth,'seed',1.5],[doc.head.smileStyle,'gumExposure',2],[doc.look.creatorDental,'Whiteness',-2],[doc.look.creatorDental,'GumTone',NaN]]){
    const value=field[id];field[id]=bad
    assert.throws(()=>parseFace(doc,head),/Invalid/)
    field[id]=value
  }
})
