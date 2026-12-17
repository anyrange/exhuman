import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createDigitSculpt} from '../../src/extremities/sculpt.js'
import {toes,fingers} from '../../src/extremities/controls.js'

// Small triangular probes on mirrored feet. Each samples one tissue layer
// without a triangle connecting it to the opposite side of the foot.
function fixture(){
  const jointNames=['root'],joints=[0,0,0],rotations=[0,0,0,1]
  const positions=[],triangles=[],indices={}
  for(const sign of [1,-1]){
    const side=sign>0?'left':'right'
    function joint(name,x,y,z){
      jointNames.push(name+'_'+side[0])
      joints.push(sign*x,y,z)
      rotations.push(0,-sign*Math.SQRT1_2,0,Math.SQRT1_2)
    }
    joint('foot',.1,.08,0)
    joint('ball',.1,.02,.1)
    joint('hand',.35,1,0)
    for(const id of fingers)for(let i=1;i<=3;i++)joint(id+'_0'+i,.35,1,.02*i)
    for(const [i,id] of toes.entries()){
      joint(id+'_01',.06+.02*i,.02,.10)
      joint(id+'_02',.06+.02*i,.02,.12)
    }
    for(const [label,x,y,z] of [
      ['ankle',.122,.094,.0055],['waist',.1,.0192,.0335],['shin',.11,.192,0],
      ['inner',.06,.02,.088],['outer',.15,.02,.076],['instep',.1,.07,.05],
      ['sole',.06,0,.088],['arch',.1,.01,.05],['toe',.06,.02,.15],['heel',.1,.02,-.03]
    ]){
      indices[side+label]=positions.length
      const i=positions.length/3
      positions.push(x*sign,y,z,x*sign,y,z+.001,(x+.001)*sign,y,z)
      triangles.push(i,i+1,i+2)
    }
  }
  const anchor=Float32Array.from(positions)
  const sculpt=createDigitSculpt({jointNames,anchor,triangles,offsets:new Uint32Array(1+anchor.length/3)})
  const rest={positions:anchor,joints:Float32Array.from(joints),rotations:Float32Array.from(rotations)}
  return settings=>{
    const changed=sculpt(rest,settings)
    assert.deepEqual(changed.joints,rest.joints)
    assert.deepEqual(changed.rotations,rest.rotations)
    return (label,axis=0,side='left')=>{
      const k=indices[side+label]+axis
      return Math.round(1e5*(changed.positions[k]-anchor[k]))/100
    }
  }
}

test('each side of the ball fills independently in millimetres and mirrors across the body',()=>{
  const sculpt=fixture()
  const inner=sculpt({innerBall:3})
  assert.equal(inner('inner'),-3)
  assert.equal(inner('inner',0,'right'),3)
  assert.equal(inner('outer'),0)
  const outer=sculpt({left:{outerBall:-2}})
  assert.equal(outer('outer'),-2)
  assert.equal(outer('outer',0,'right'),0)
  assert.equal(outer('inner'),0)
})

test('instep volume follows the upper surface while preserving the sole, arch, heel and toe tips',()=>{
  const change=fixture()({instepFullness:9,innerBall:-4,outerBall:5,right:{instepFullness:-3}})
  assert.equal(change('instep',1),7)
  assert.equal(change('instep',1,'right'),-3)
  for(const label of ['sole','arch','heel','toe'])for(const axis of [0,1,2])assert.equal(change(label,axis),0)
})

test('the ankle and midfoot can offset in opposite directions without shifting the skeleton or toes',()=>{
  const change=fixture()({ankleOffset:3,archBend:-4,right:{archBend:0}})
  assert.equal(change('ankle'),3)
  assert.equal(change('ankle',0,'right'),-3)
  assert.ok(change('waist') < -3.9)
  assert.ok(Math.abs(change('waist',0,'right'))<.1)
  for(const label of ['toe','heel','shin'])for(const axis of [0,1,2])assert.equal(change(label,axis),0)
  assert.equal(change('sole',1),0)
  assert.equal(change('arch',1),0)
})
