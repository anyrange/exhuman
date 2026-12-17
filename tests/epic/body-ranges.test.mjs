import test from 'node:test'
import assert from 'node:assert/strict'
import {rig,read} from '../../scripts/qa/shape.mjs'
import {loadEpicPresets} from '../../src/presets/epic.js'
import {bodyGroups,defaultRanges} from '../../src/epic/ranges.js'
import {project,calculate} from '../../src/app/models.js'
import {normalizeProject} from '../../src/app/storage.js'
import {stateFor} from '../../src/app/runtime.js'
import {blendPoint} from '../../src/app/blend.js'
import {legacyDetail} from '../../src/survey/legacy.js'
const b=await rig()
const native=await b.enableReference()
const library=await loadEpicPresets(b)
function close(a,b,eps=1e-5){assert.ok(Math.abs(a-b)<=eps,[a,b,eps].join(' '))}
test('Creator has 30 distinct inputs, 28 editable and 2 read-only',()=>{
  const ids=Object.values(bodyGroups).flat()
  assert.deepEqual(ids.toSorted((a,b)=>a-b),Array.from({length:30},(_,i)=>i))
  assert.equal(b.controls.filter(c=>!c.diagnostic).length,28)
  assert.deepEqual(b.controls.filter(c=>c.diagnostic).map(c=>c.id),[22,5])
  assert.deepEqual(defaultRanges,{scaleByHeight:true,unlock:false,multiplier:2.5,showMeasurements:true})
})
test('measurement ranges use the height target, native global sweep and exact scaled endpoints',()=>{
  const s=project('asian')
  assert.deepEqual(s.targets,{})
  const m=calculate(b,s)
  // The calibrated Petite prior includes regional GUI edits after the
  // unpinned measurement fit. Check its actual height before any lock.
  close(m.creatorValues[0],167.9505,.0001)
  close(native.ranges()[4].min,60.81479,.00006)
  calculate(b,{...s,targets:{0:154}})
  const t=native.ranges()
  close(t[27].min,-2.75306129455)
  close(t[29].min,-2.3231425)
  close(t[28].min,-2)
  close(t[4].min,58.35294,.00006)
  close(t[11].min,41.68235,.00006)
  const fixed=native.ranges({scaleByHeight:false})
  close(fixed[4].min,55);close(fixed[11].min,39)
  const unlocked=native.ranges({unlock:true})
  for(const [i,r] of t.entries())for(const key of ['min','max']){
    const mid=(r.min+r.max)/2
    close(unlocked[i][key],mid+(r[key]-mid)*2.5,.00005)
  }
  for(const target of [96,135,186,220,310]){
    const expected=b.ranges(m.creatorValues,{0:target})
    const got=native.ranges({height:154,target})
    for(const [i,r] of got.entries())for(const k of ['min','max'])close(r[k],expected[i][k],.00005)
  }
  assert.deepEqual(native.ranges(),t)
})
test('the lowest Fat target changes unlocked measurements, even outside their slider limits',()=>{
  const s=project('asian')
  const m=calculate(b,s)
  s.targets={0:m.creatorValues[0],27:native.ranges()[27].min}
  const low=calculate(b,s,{continueFit:true})
  assert.ok(low.creatorValues[4]<native.ranges()[4].min)
  assert.ok(low.creatorValues[11]<m.creatorValues[11])
  assert.ok(Math.abs(low.creatorValues[0]-m.creatorValues[0])<.2)
  assert.equal(Object.keys(s.targets).length,2)
  const restore=normalizeProject({...s,solved:Array.from(low.raw)},library)
  const m2=calculate(b,restore)
  assert.deepEqual(m2.raw,low.raw)
  assert.deepEqual(m2.creatorValues,low.creatorValues)
})
test('legacy fitting targets are released while deliberate changes survive migration',()=>{
  const before={preset:'asian',targets:{...b.presets.asian,4:63.4,11:49}}
  const s=normalizeProject(before,library)
  assert.deepEqual(s.targets,{4:63.4,11:49})
  const explicit=normalizeProject({...before,ranges:defaultRanges},library)
  assert.deepEqual(explicit.targets,before.targets)
})
test('regional blending remains available without stock body snapshots',()=>{
  assert.deepEqual(library.entries,[])
  assert.ok(library.regions.length>0)
  assert.throws(()=>library.load('ue:Missing'),/retired/)
})
test('the native three-source weight tool agrees with the UI radial directions and dead zone',()=>{
  for(const [p,w] of [[[0,0],[0,0,0]],[[0,-1],[1,0,0]],[[0,-2],[1,0,0]],[[-Math.sqrt(.75),.5],[0,1,0]],[[Math.sqrt(.75),.5],[0,0,1]],[[0,.5],[0,.25,.25]],[[0,.006],[0,0,0]]]){
    native.blendWeights(...p).forEach((v,i)=>close(v,w[i]))
  }
  for(let i=0;i<90;i++){
    const p=[.87*Math.sin(i),.87*Math.cos(i)]
    const w=native.blendWeights(...p),restored=blendPoint(w)
    close(p[0],restored[0]);close(p[1],restored[1])
  }
})
test('restoring an earlier preview updates untouched stations without losing adjustments',()=>{
  const saved={preset:'asian',sections:{rows:[[462,10,-2],[350,-17,-5]]}}
  const p=normalizeProject(saved,library),base={detail:legacyDetail}
  assert.equal(p.custom,false)
  const row=(s,y)=>s.detail.sections.rows.find(r=>r[0]===y)
  assert.deepEqual(row(p,462),[462,10,...row(base,462).slice(2)])
  assert.deepEqual(row(p,350),[350,row(base,350)[1],-5,...row(base,350).slice(3)])
  assert.deepEqual(p.detail.sections.surface,base.detail.sections.surface)
  row(p,462)[2]=-2
  const r=normalizeProject(p,library)
  assert.deepEqual(row(r,462),[462,10,-2,...row(base,462).slice(3)])
  assert.deepEqual(r.detail.sections,p.detail.sections)
  assert.notEqual(row(r,462),row(p,462))
})
test('the native surface tape probe leaves the next interactive fit intact',()=>{
  const a=project('asian')
  const seed=calculate(b,a).raw
  const surfaces=native.evaluate(seed,{0:154})
  const first=native.evaluate(seed,{27:-1.4},{follow:true})
  native.evaluate(seed,{0:154})
  const unchanged=native.ranges()
  const cm=b.base.slice()
  const probe=native.measure(cm,surfaces.raw)
  assert.deepEqual(native.ranges(),unchanged)
  assert.equal(probe.samples.length,30)
  assert.ok(probe.samples[16].length>15)
  for(const key of [27,28,29])assert.equal(probe.values[key],surfaces.values[key])
  assert.throws(()=>native.measure(cm.subarray(3),surfaces.raw),RangeError)
  const next=native.evaluate(seed,{27:-1.4},{follow:true})
  assert.deepEqual(next.raw,first.raw)
  assert.deepEqual(next.values,first.values)
  assert.deepEqual(next.samples,first.samples)
})
test('body delta scales fitted vertex and joint offsets, preserves the stored head and is reversible',async()=>{
  const state=project('asian')
  const source=library.fromFrame(calculate(b,state))
  const donor=library.fromFrame(calculate(b,stateFor('asian','epic')))
  const entry=library.blend(source,[{file:donor,weight:.4}],{region:'Whole'})
  const body={...b,evaluate:entry.evaluate}
  assert.equal(typeof b.native.blendRegions,'function')
  const result=bodyDelta=>calculate(body,{...state,bodyDelta,solved:Array.from(entry.raw)})
  const full=result(1),flat=result(0),mid=result(.5),again=result(1)
  assert.deepEqual(full.restPositions,again.restPositions)
  assert.deepEqual(full.restJoints,again.restJoints)
  assert.deepEqual(full.values,again.values)
  assert.deepEqual(flat.raw,full.raw)
  for(const k of ['restPositions','restJoints']){
    let d=0,e=0
    for(let j=0;j<full[k].length;j++){
      d=Math.max(Math.abs(flat[k][j]-full[k][j]),d)
      e=Math.max(Math.abs(mid[k][j]-(flat[k][j]+full[k][j])*.5),e)
    }
    assert.ok(d>.0001,'Body delta should displace '+k)
    assert.ok(e<.0000002,'Should remain linear '+k)
  }
  assert.equal(normalizeProject({...state,bodyDelta:.5},library).bodyDelta,.5)
})
