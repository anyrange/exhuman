import {test} from 'node:test'
import assert from 'node:assert/strict'
import {measureExtremity,markerPosition,sampleMetric,solveMeasurement,measurementCSV} from '../../src/extremities/measure.js'
import {rig} from '../../scripts/qa/shape.mjs'
import {project,calculate} from '../../src/app/models.js'
const b=await rig()
test('Section samples track posed surfaces, but changing the pose cannot shorten a measured bone',()=>{
  const s=project('asian')
  const m=calculate(b,s)
  const first=measureExtremity(b,m,'Hands','left')
  const before=markerPosition(m,first.rows[2].metrics.Length.path.at(-1))
  s.digits.left.middlePip=60
  const after=calculate(b,s),second=measureExtremity(b,after,'Hands','left')
  assert.deepEqual(first.rows.map(r=>r.segments),second.rows.map(r=>r.segments))
  assert.ok(markerPosition(after,first.rows[2].metrics.Length.path.at(-1)).distanceTo(before)>.005)
  assert.equal(measurementCSV(b,m).trim().split('\r\n').length,123)
})
test('Dorsal and plantar directions are consistent on the fully mirrored local frames',()=>{
  for(const key of ['asian','neutral']){
    const settings=project(key)
    for(const area of ['Hands','Feet']){
      const base=measureExtremity(b,calculate(b,settings),area,'left')
      for(const r of base.rows){
        settings.digits[r.id+'Depth']=12
        const trial=calculate(b,settings)
        const values=['left','right'].map(side=>sampleMetric(b,trial,area,side,r.id+'Depth').mm)
        assert.ok(values.every(x=>x>r.metrics.Depth.mm+.25),r.id+': '+values)
        assert.ok(Math.abs(values[0]-values[1])<.08,r.id+' mirror mismatch')
        delete settings.digits[r.id+'Depth']
      }
    }
  }
})
test('An absolute dimension is solved per side and out-of-range input reports the achieved value',()=>{
  const s=project('asian')
  const current=sampleMetric(b,calculate(b,s),'Feet','right','bigtoeDepth')
  const f=x=>{
    s.digits.right.bigtoeDepth=x
    return sampleMetric(b,calculate(b,s),'Feet','right','bigtoeDepth').mm
  }
  const answer=solveMeasurement(current,20.4,f)
  assert.ok(!answer.limited&&Math.abs(f(answer.value)-20.4)<.013)
  const limit=solveMeasurement(current,100,f)
  assert.ok(limit.limited&&limit.value===22)
  assert.throws(()=>solveMeasurement(current,-1,f))
})
