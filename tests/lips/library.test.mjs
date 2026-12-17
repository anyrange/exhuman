import {test} from 'node:test'
import assert from 'node:assert/strict'
import {unzipSync,zipSync} from 'fflate'
import {project} from '../../src/app/models.js'
import {bundle,readProject,normalizeProject,maxLipPresets} from '../../src/app/storage.js'
import {packLipMap} from '../../src/lips/map.js'
import {applyLipPreset,captureLipPreset,checkedLipRecipe,checkedLipPreset,matchesLipPreset} from '../../src/lips/recipe.js'
// Synthetic channel values exercise serialization without a photo fixture.
const lipMap=packLipMap(new Uint8Array(512*256*4).fill(128),'photo')
const preset=checkedLipRecipe({values:{upperLip:12},anatomy:{left:{lowerShelf:8},right:{lowerUndercut:9}},
  expression:{},look:{lipMap,lipDefinition:0,lipScattering:0}})
const card=()=>checkedLipPreset({...preset,name:'Sample',id:crypto.randomUUID(),thumb:'data:image/jpeg;base64,/9j/2Q=='})

test('A preset applies a full lip fit and clears stale lip fields while preserving the rest of the character',()=>{
  const s=project('asian')
  Object.assign(s.head,{preset:'iris',values:{noseWidth:13,lowerLip:43},anatomy:{left:{tip:4,sealWing:41},right:{bowNotch:-24}},
    expression:{jawOpen:.2,smile:.6,blink:.9},rawExpression:{eyeBlinkL:.1},teeth:{jawOpen:.51}})
  Object.assign(s.look,{skin:'#deaf9c',lightAngle:61,lipDefinition:77,lipScattering:44})
  const before=structuredClone(s)
  applyLipPreset(s,preset)
  assert.ok(matchesLipPreset(captureLipPreset(s),preset))
  assert.equal(s.head.preset,'iris')
  assert.equal(s.head.values.noseWidth,13)
  assert.equal(s.head.values.upperLip,12)
  assert.equal(s.head.anatomy.left.tip,4)
  assert.equal(s.head.anatomy.left.lowerShelf,8)
  assert.equal(s.head.anatomy.right.lowerUndercut,9)
  assert.equal(s.head.anatomy.left.sealWing,undefined)
  assert.equal(s.head.anatomy.right.bowNotch,undefined)
  assert.deepEqual(s.head.expression,{blink:.9})
  assert.deepEqual(s.head.rawExpression,before.head.rawExpression)
  assert.deepEqual(s.head.teeth,before.head.teeth)
  assert.deepEqual(s.attachments,before.attachments)
  assert.deepEqual(s.camera,before.camera)
  assert.equal(s.look.lipScattering,0)
  assert.equal(s.look.lipDefinition,0)
  assert.ok(s.look.lipMap===lipMap)
  assert.equal(s.look.skin,before.look.skin)
  assert.equal(s.look.lightAngle,before.look.lightAngle)
})

test('changing lip presets preserves other regions, captures preset defaults and can leave the pose untouched',()=>{
  const s=project('neutral')
  s.head.preset='iris'
  s.head.expression='laugh'
  s.head.anatomy={left:{upperWingPad:61},right:{upperWingPad:-17}}
  const original=captureLipPreset(s)
  assert.equal(original.values.mouthWidth,-4)
  assert.equal(original.expression.jawOpen,.58)
  applyLipPreset(s,preset,false)
  assert.equal(s.head.expression,'laugh')
  assert.ok(matchesLipPreset(captureLipPreset(s),preset,false))
  assert.ok(!matchesLipPreset(captureLipPreset(s),preset,true))
  applyLipPreset(s,original)
  assert.deepEqual(captureLipPreset(s),original)
  assert.ok(!Object.hasOwn(s.look,'lipMap'))
  s.head.anatomy.left.upperWingPad=-5
  assert.equal(original.anatomy.left.upperWingPad,61)
})

test('project lip presets travel independently of active look and are checked before loading',async()=>{
  const s=project('asian')
  assert.equal((await readProject(await bundle(s))).lipLibrary,undefined)
  s.lipLibrary=[card(),card(),card()]
  const bytes=await bundle(s)
  const files=unzipSync(bytes)
  assert.ok(files['project.json'].length<2000000)
  const next=await readProject(bytes)
  assert.deepEqual(next.lipLibrary,s.lipLibrary)
  assert.equal(next.look.lipMap,undefined)
  assert.equal((await readProject(bytes,undefined,{faceOnly:true})).lipLibrary,undefined)
  files['lips.json'][1]^=1
  await assert.rejects(readProject(zipSync(files)),/lip library/)
  delete files['lips.json']
  await assert.rejects(readProject(zipSync(files)),/lip library/)
})

test('the recipe accepts only bounded lip controls, a local thumbnail and a validated map',()=>{
  const row=card(),s=project('neutral')
  const sanitized=checkedLipPreset({...row,extra:'source',look:{...row.look,faceMap:'unused'},values:{...row.values,noseWidth:44}})
  assert.deepEqual(row,sanitized)
  for(const bad of [{thumb:'http://invalid.example/test'},{name:' '},{look:{lipMap:'bad'}},{look:{lipColor:'test'}},
    {anatomy:{left:{bow:-109},right:{}}},{values:{upperLip:Infinity}},{expression:{jawOpen:1.3}}]){
    assert.throws(()=>normalizeProject({...s,lipLibrary:[{...row,...bad}]}))
  }
  assert.throws(()=>normalizeProject({...s,lipLibrary:[row,row]}),/Duplicate/)
  assert.throws(()=>normalizeProject({...s,lipLibrary:Array(maxLipPresets+1).fill(row)}))
  const current=structuredClone(s)
  assert.throws(()=>applyLipPreset(s,{...row,look:{lipMap:'corrupt'}}))
  assert.deepEqual(s,current)
})
