import test from 'node:test'
import assert from 'node:assert/strict'
import {Quaternion,Vector3} from 'three'
import {createFootRig} from '../../src/extremities/foot-rig.js'
import {toes} from '../../src/extremities/controls.js'

// Synthetic opposed edges on either side of each distal shaft. Start with
// 1 mm of air between them, then simulate two tips turning into that gap.
function fixture(inset,depth=.02,crease=false){
  const anchor=[],jointNames=[],jointBase=[],jointRotation=[],jointIds=[],weights=[],offsets=[0]
  for(const sign of [1,-1]){
    const q=Math.SQRT1_2
    function joint(name,x,z){
      jointNames.push(name+(sign===1?'_l':'_r'))
      jointBase.push(sign*100*x,2,100*z)
      jointRotation.push(...(sign===1?[0,-q,0,q]:[q,0,-q,0]))
      return jointNames.length-1
    }
    joint('foot',.15,.03)
    joint('ball',.15,.11)
    for(const [d,name] of toes.entries()){
      const x=.10+d*.017
      joint(name+'_01',x,.12)
      const id=joint(name+'_02',x,.15)
      for(const w of [-.008,.008]){
        anchor.push(sign*(x+w),.02,.15+depth)
        jointIds.push(id)
        weights.push(1)
        offsets.push(weights.length)
      }
    }
  }
  // Optional plantar midpoint between the second toe's two edges.
  let topology
  if(crease){
    anchor[7]=anchor[10]=.013
    anchor.push(.117,.013,.15+depth)
    jointIds.push(jointIds[2])
    weights.push(1)
    offsets.push(weights.length)
    topology={offsets:[...Array(21).fill(0),2],neighbors:[2,3]}
  }
  const solve=createFootRig({anchor,jointNames,jointBase,jointRotation,jointIds,weights,offsets,topology})
  return (settings,{tilt=0,ground=false,shift=0}={})=>{
    const positions=anchor.slice()
    for(const start of [0,30])for(const i of [6,9,12,15])positions[start+i]+=(start?-1:1)*(i<12?inset:-inset)
    const rotations=jointRotation.slice()
    if(tilt){
      const ball=4*jointNames.indexOf('ball_l')
      new Quaternion().setFromAxisAngle(new Vector3(0,0,1),tilt)
        .multiply(new Quaternion().fromArray(rotations,ball)).toArray(rotations,ball)
      for(let k=1;k<30;k+=3)positions[k]=0
    }
    if(crease)positions[60]+=shift
    const joints=jointBase.map(x=>x*.01)
    const rest={positions:anchor,joints,rotations:jointRotation}
    return solve({positions,rotations,joints},settings,{ground,rest}).positions
  }
}

const pair={indextoeTipHeading:15,middletoeTipHeading:-15}
test('tip-only contact keeps each distal pad rigid and solves the entire chain on either side',()=>{
  const pose=fixture(.005)
  const rest=pose({}),both=pose(pair),left=pose({left:pair})
  assert.deepEqual(pose({indextoeTipHeading:0}),rest)
  assert.deepEqual(left.slice(30),rest.slice(30))
  assert.deepEqual(left.slice(0,30),both.slice(0,30))
  for(let k=0;k<30;k+=6){
    assert.ok(Math.abs(both[k]+both[k+30])<1e-8)
    assert.ok(Math.abs(both[k+3]-both[k]-.016)<1e-8)
    if(k<24)assert.ok(both[k+6]-both[k+3]>.0003)
  }
  assert.deepEqual(pose(pair),both)
})

test('tip contact covers the shaft, eases in near zero, and leaves clear edges alone',()=>{
  const clear=fixture(0)
  assert.deepEqual(clear(pair),clear({}))
  const shaft=fixture(.0015,-.003)
  const rest=shaft({}),tiny=shaft({indextoeTipHeading:.0001}),moved=shaft(pair)
  assert.ok(moved[12]>moved[9])
  assert.ok(rest[12]<rest[9])
  assert.ok(Math.abs(tiny[12]-rest[12])<1e-8)
})

test('a tip-only edit on a tilted foot respects ground without shifting the opposite side',()=>{
  const pose=fixture(.003),settings={left:pair}
  const free=pose(settings,{tilt:.28}),loaded=pose(settings,{tilt:.28,ground:true})
  const heights=Array.from({length:10},(_,k)=>k*3+1)
  assert.ok(heights.some(k=>free[k]<0))
  for(const k of heights)assert.equal(loaded[k],Math.max(0,free[k]))
  assert.deepEqual(loaded.slice(30),pose({}).slice(30))
})

test('transition from gather to shaft contact is continuous through a zero tip angle',()=>{
  const pose=fixture(.002,-.003)
  const at=turn=>pose({indextoeTipHeading:turn,toeGather:100})
  for(const angle of [-.5,0,.5]){
    const a=at(angle-.0001),b=at(angle+.0001)
    assert.ok(a.every((x,k)=>Math.abs(x-b[k])<1e-7))
  }
})

test('a turned and curled pad relaxes a compressed crease without rounding its neighbours',()=>{
  const pose=fixture(0,.0045,true)
  const turn={indextoeTipHeading:18}
  const curl={...turn,indextoeIp:29,indextoeDip:20}
  const loaded=pose(curl,{shift:.005})
  const open=pose(turn,{shift:.005})
  assert.ok(loaded[60]>.117&&loaded[60]<open[60]-.002)
  assert.deepEqual(loaded.slice(0,60),open.slice(0,60))
  assert.deepEqual(pose(curl,{shift:.0005}),pose(turn,{shift:.0005}))
})
