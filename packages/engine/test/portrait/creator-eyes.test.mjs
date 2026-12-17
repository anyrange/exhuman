import test from 'node:test'
import assert from 'node:assert/strict'
import characters from '../../src/portrait/creator-character-data.json' with {type:'json'}
import {checkedPair,defaultEyes,editedPair,eyeGroups,eyeLimits,eyeMatches,eyePatterns,eyePresetFile,eyePresets,eyeReset,irisNumber,namedEyes,pairFor,readEyePreset} from '../../src/portrait/creator-eyes.ts'

test('Eye material records cover the two defaults, all eye pairs and the local fallback',()=>{
  assert.equal(eyePatterns.length,9)
  assert.equal(eyePresets.length,12)
  assert.deepEqual(characters,{})
  assert.equal(namedEyes('asian'),undefined)
  assert.equal(pairFor({},'custom'),defaultEyes)
  for(const original of [defaultEyes,...eyePresets]){
    const pair=checkedPair(original)
    assert.ok(eyeMatches(pair,original))
    const file=eyePresetFile(pair,'A')
    assert.equal(file.format,'humanoit.eyes/1')
    assert.deepEqual(readEyePreset(JSON.stringify(file)).eyes,pair)
    assert.deepEqual(readEyePreset({...file,format:'ultrahuman.eyes/1'}),file)
    for(const eye of Object.values(pair)){
      assert.ok(irisNumber(eye.Iris.IrisPattern)>0)
      assert.deepEqual(Object.keys(eye),eyeGroups)
      for(const group of eyeGroups)assert.deepEqual(Object.keys(eye[group]),Object.keys(eyeReset[group]))
    }
  }
})
test('Single-eye edits are isolated and Both copies the complete left material',()=>{
  const p=checkedPair(defaultEyes)
  const old=structuredClone(p)
  const l=editedPair(p,'left','Iris',{IrisPattern:'Iris009'})
  const r=editedPair(l,'right','Iris',{IrisPattern:'Iris001'})
  assert.deepEqual(l.EyeRight,old.EyeRight)
  assert.deepEqual(l.EyeLeft,r.EyeLeft)
  assert.deepEqual(p,old)
  assert.notDeepEqual(r.EyeLeft,r.EyeRight)
  const both=editedPair(r,'both','Pupil',{Dilation:.85})
  assert.deepEqual(both.EyeLeft,both.EyeRight)
  assert.equal(both.EyeRight.Iris.IrisPattern,'Iris009')
  both.EyeRight.Iris.IrisPattern='Iris003'
  assert.equal(both.EyeLeft.Iris.IrisPattern,'Iris009')
})
test('The source intervals accept the endpoints and reject invalid or missing data',()=>{
  for(const group of eyeGroups)for(const [k,[lo,hi]] of Object.entries(eyeLimits[group])){
    for(const v of [lo,hi])assert.equal(editedPair(defaultEyes,'left',group,{[k]:v}).EyeLeft[group][k],v)
    for(const v of [null,undefined,NaN,Infinity,String(hi),lo-.001,hi+.001])assert.throws(()=>editedPair(defaultEyes,'left',group,{[k]:v}),/Invalid eye preset/)
  }
  assert.throws(()=>checkedPair({EyeLeft:defaultEyes.EyeLeft}),/Invalid eye preset/)
  assert.throws(()=>editedPair(defaultEyes,'left','Iris',{IrisPattern:'Iris010'}),/Invalid eye preset/)
  assert.throws(()=>readEyePreset({format:'unknown',eyes:defaultEyes}),/Invalid eye preset/)
})
