import test from 'node:test'
import assert from 'node:assert/strict'
import {head,rest,data} from '../../scripts/precision/measure.mjs'
import {browMuscles} from '../../src/head/brow-muscles.js'
import {folded} from '../../src/precision/solve/step.js'
const pose=h=>head.apply(rest,h).head
const base=pose({})
const delta=(q,v,k=1)=>1000*(q.anchor[3*v+k]-base.anchor[3*v+k])
test('regional recruitment lifts, gathers, lowers and compresses using the fitted joints',()=>{
  const act=k=>pose({expression:{[k]:1}})
  const inner=act('frontalMedialL'),outer=act('frontalLateralL')
  assert.ok(delta(inner,5117)>4&&delta(inner,5117)>delta(inner,5120))
  assert.ok(delta(outer,5118)>2&&delta(outer,5120)>delta(outer,5117))
  assert.ok(Math.abs(delta(inner,head.mirrorVertex(5117)))<.05)
  const gather=act('corrugatorL')
  assert.ok(delta(gather,5117,0)<-1&&delta(gather,5117)<-.4)
  assert.ok(delta(act('depressorBrowL'),5117)<-2)
  assert.ok(delta(act('procerus'),16044)<-1)
  const ring=act('orbitalSqueezeL')
  assert.ok(delta(ring,7636)>1&&delta(ring,5118)<-.5&&delta(ring,5111)>1)
  // Neutral bypasses skinning. Compare against the same float32 palette
  // used by the native brow action to isolate unrelated movement.
  const skinned=pose({expression:{browRaise:1}})
  for(const q of [inner,outer,gather,ring]){
    assert.deepEqual(q.teeth,skinned.teeth)
    assert.deepEqual(q.eyeLeft,skinned.eyeLeft)
    assert.deepEqual(q.eyeRight,skinned.eyeRight)
  }
})
test('raw overrides, blink closure, binding replay and neutral identity remain independent',()=>{
  const shape={preset:'kai',anatomy:{left:{browInnerY:18,hairPeak:30}}}
  const expression={corrugatorL:.8,frontalLateralR:.8,orbitalSqueezeL:.8}
  const q=pose({...shape,expression})
  const binding=head.binding(shape)
  assert.deepEqual(binding.raw({expression}),q.raw)
  const locked=pose({...shape,expression,rawExpression:{browDownL:.125}})
  assert.equal(locked.raw[head.rawControls.indexOf('browDownL')],.125)
  assert.deepEqual(pose({expression:{blink:1,orbitalSqueezeL:1}}).anchor,pose({expression:{blink:1}}).anchor)
  assert.deepEqual(head.neutral({...shape,expression}).head,head.neutral(shape).head)
  assert.deepEqual(pose({}).anchor,base.anchor)
})
test('independent and combined maximum activations retain triangle orientation on different identities',()=>{
  const mixed=[{frontalMedialL:1,frontalLateralL:1},{frontalLateralL:1,orbitalSqueezeL:1},
    Object.fromEntries(browMuscles.map(([k])=>[k,1])),'browFurrow','browQuery']
  for(const preset of ['neutral','lena','noa','kai']){
    const a=pose({preset}).anchor
    for(const expression of [...browMuscles.map(([k])=>({[k]:1})),...mixed]){
      const b=pose({preset,expression})
      assert.ok(b.raw.every(v=>v>=0&&v<=1)&&b.raw.some(Boolean))
      assert.ok(!folded(data.triangles,a,b.anchor),preset+' '+JSON.stringify(expression))
    }
  }
})
