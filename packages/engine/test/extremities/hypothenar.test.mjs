import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createDigitSculpt} from '../../src/extremities/sculpt.js'
import {fingers,toes} from '../../src/extremities/controls.js'

// Synthetic mirrored hands, fingers pointing forward. The helper joint
// occupies the same space as the outer pad to detect skeletal edits.
function fixture(span=.04){
  const jointNames=['root'],joints=[0,0,0],rotations=[0,0,0,1]
  const points=[],triangles=[],index={}
  for(const sign of [1,-1]){
    const side=sign>0?'left':'right',s=Math.SQRT1_2
    function joint(name,x,y,z){
      jointNames.push(name+'_'+side[0])
      joints.push(sign*x,y,z)
      if(sign>0)rotations.push(0,-s,0,s)
      else rotations.push(s,0,-s,0)
    }
    joint('hand',.4,1,0)
    joint('pinky_metacarpal',.357,1.016,.054)
    for(const [i,id] of fingers.entries())for(let n=1;n<=3;n++)
      joint(id+'_0'+n,.4+span*(2-i)/2,1,.1+.025*(n-1))
    joint('foot',.1,.08,0)
    joint('ball',.1,.02,.1)
    for(const [i,id] of toes.entries()){
      joint(id+'_01',.06+.02*i,.02,.1)
      joint(id+'_02',.06+.02*i,.02,.12)
    }
    for(const [name,x,y,z] of [
      ['pad',.357,1.016,.054],['back',.357,.98,.054],['middle',.4,1.016,.054],
      ['thumb',.443,1.016,.054],['wrist',.357,1.016,0],['little',.357,1.016,.1]
    ]){
      const i=points.length/3
      index[side+name]=points.length
      points.push(x*sign,y,z,x*sign,y+.001,z,(x+.001)*sign,y,z)
      triangles.push(i,i+1,i+2)
    }
  }
  const anchor=Float32Array.from(points)
  const rest={positions:anchor,joints:Float32Array.from(joints),rotations:Float32Array.from(rotations)}
  const sculpt=createDigitSculpt({jointNames,anchor,triangles,offsets:new Uint32Array(1+points.length/3)})
  return settings=>{
    const snapshot=structuredClone(rest)
    const m=sculpt(rest,settings)
    assert.deepEqual(rest,snapshot)
    assert.deepEqual(m.joints,rest.joints)
    assert.deepEqual(m.rotations,rest.rotations)
    const shift=(side,name,axis=0)=>{
      const i=index[side+name]+axis
      return Math.round(1e5*(m.positions[i]-anchor[i]))/100
    }
    return {same:m===rest,shift}
  }
}

test('outer palm width is neutral when absent, zero or nonfinite',()=>{
  const sculpt=fixture()
  for(const value of [undefined,0,NaN,Infinity])assert.ok(sculpt({hypothenarWidth:value}).same)
})

test('width follows the mirrored outer edge and rounds only its palm-facing side',()=>{
  const {shift}=fixture()({hypothenarWidth:2})
  for(const side of ['left','right']){
    const dx=side==='left'?-2:2
    assert.equal(shift(side,'pad'),dx)
    assert.equal(shift(side,'back'),dx)
    assert.ok(shift(side,'pad',1)>0)
    assert.equal(shift(side,'back',1),0)
    assert.equal(shift(side,'pad',2),0)
    for(const name of ['wrist','middle','thumb','little'])for(let k=0;k<3;k++)assert.equal(shift(side,name,k),0)
  }
})

test('one-sided edits honor overrides, signed limits and narrow or degenerate hands',()=>{
  const sculpt=fixture()
  const {shift}=sculpt({hypothenarWidth:50,left:{hypothenarWidth:0}})
  assert.equal(shift('left','pad'),0)
  assert.equal(shift('right','pad'),3)
  assert.equal(sculpt({left:{hypothenarWidth:-50}}).shift('left','pad'),2)
  assert.ok(fixture(.015)({hypothenarWidth:3}).shift('right','pad')<2)
  assert.equal(fixture(0)({hypothenarWidth:3}).shift('right','pad'),0)
})
