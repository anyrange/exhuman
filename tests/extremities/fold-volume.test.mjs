import test from 'node:test'
import assert from 'node:assert/strict'
import {Quaternion,Vector3} from 'three'
import {createFolds} from '../../src/extremities/folds.js'
import {toes} from '../../src/extremities/controls.js'

// An isolated plantar triangle, optionally facing a second wall of skin.
// The local hinge extends along X, with transverse width along Z.
function patch(gap,opposing='ball_l'){
  const jointNames=['l','r'].flatMap(s=>['foot','ball',...toes.flatMap(id=>[id+'_01',id+'_02'])].map(id=>id+'_'+s))
  const tip=jointNames.indexOf('indextoe_02_l')
  const jointBase=new Float32Array(jointNames.length*3)
  jointBase.set([15,3,14],3*tip)
  const jointRotation=Float32Array.from(jointNames.flatMap(()=>[0,0,0,1]))
  const points=[.147,.02,.134, .147,.02,.146, .154,.02,.140]
  const triangles=[0,1,2],jointIds=[tip,tip,tip]
  if(gap){
    points.push(...points.map((v,k)=>k%3===1?v+gap:v))
    triangles.push(3,5,4)
    jointIds.push(...Array(3).fill(jointNames.indexOf(opposing)))
  }
  const anchor=Float32Array.from(points)
  const offsets=Uint32Array.from({length:jointIds.length+1},(_,i)=>i)
  const finish=createFolds({anchor,triangles,jointBase,jointNames,jointRotation,jointIds,offsets,
    weights:new Float32Array(jointIds.length).fill(1)})
  return (q=new Quaternion())=>{
    const positions=anchor.slice(),rotations=jointRotation.slice()
    for(let k=0;k<positions.length;k+=3)new Vector3().fromArray(anchor,k).applyQuaternion(q).toArray(positions,k)
    for(let k=0;k<rotations.length;k+=4)q.toArray(rotations,k)
    finish({positions,rotations},{left:{indextoeIp:25}},{ground:false})
    return positions
  }
}
const width=p=>p[5]-p[2]

test('plantar flexion still relaxes the crease without collapsing transverse width',()=>{
  const p=patch()()
  assert.ok(width(p)>.012*.79)
  assert.ok(p[6]-p[0]<.007*.5)
})

test('the transverse correction follows a rolled foot and does not accumulate',()=>{
  const solve=patch(),p=solve()
  const q=new Quaternion().setFromAxisAngle(new Vector3(1,2,3).normalize(),1.1)
  const rolled=solve(q)
  for(let k=0;k<p.length;k+=3){
    const expected=new Vector3().fromArray(p,k).applyQuaternion(q)
    assert.ok(expected.distanceTo(new Vector3().fromArray(rolled,k))<1e-6)
  }
  assert.deepEqual(solve(),p)
})

test('opposed plantar folds keep their clearance while adjacent toes leave width intact',()=>{
  const tight=width(patch(.002)()),middle=width(patch(.005)()),free=width(patch()())
  assert.ok(tight<.1*free)
  assert.ok(Math.abs(middle-(tight+free)*.5)<1e-6)
  assert.equal(width(patch(.002,'middletoe_02_l')()),free)
})

// A soft raised strip under an outer hinge. Its IP control already
// saturates the initial fold mask, isolating extra curl relaxation.
test('stacked curl refines the active plantar fold without changing the other side or small bends',()=>{
  const jointNames=['l','r'].flatMap(s=>['foot','ball',...toes.flatMap(id=>[id+'_01',id+'_02'])].map(id=>id+'_'+s))
  const tip=jointNames.indexOf('ringtoe_02_l')
  const jointBase=new Float32Array(jointNames.length*3)
  jointBase.set([17.4,3,14],3*tip)
  const jointRotation=Float32Array.from(jointNames.flatMap(()=>[0,0,0,1]))
  const points=[],triangles=[]
  for(let j=0;j<=16;j++){
    for(const z of [.138,.142])points.push(.166+.001*j,.010+.004*Math.sin(j*Math.PI/16),z)
    const i=2*j
    if(j)triangles.push(i-2,i-1,i,i-1,i+1,i)
  }
  const anchor=Float32Array.from(points),n=points.length/3
  const finish=createFolds({anchor,triangles,jointBase,jointNames,jointRotation,
    offsets:Uint32Array.from({length:n+1},(_,i)=>i),jointIds:new Uint16Array(n).fill(tip),
    weights:new Float32Array(n).fill(1)})
  const solve=(toeCurl,right=0)=>finish({positions:anchor.slice(),rotations:jointRotation},
    {left:{ringtoeIp:25,toeCurl},right:{toeCurl:right}},{ground:false}).positions
  const neutral=solve(0),deep=solve(100)
  const range=p=>{
    const y=p.filter((_,i)=>i%3===1)
    return Math.max(...y)-Math.min(...y)
  }
  assert.ok(range(deep)<range(neutral))
  assert.deepEqual(solve(0,100),neutral)
  assert.deepEqual(solve(4),neutral)
  assert.deepEqual(solve(100),deep)
})
