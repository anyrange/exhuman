import test from 'node:test'
import assert from 'node:assert/strict'
import {digitAngles} from '../../src/extremities/angles.js'
import {toes} from '../../src/extremities/controls.js'

const controls=values=>Object.fromEntries(toes.map((id,i)=>[id+'Spread',values[i]]))
const yaws=(angles,side='l')=>toes.map(id=>angles?.[id+'_01_'+side]?.[1]??0)
const spread=(...values)=>yaws(digitAngles({left:controls(values)}))
const distance=(a,b)=>Math.max(...a.map((v,i)=>Math.abs(v-b[i])))

test('small changes across zero keep adjacent toe headings continuous in either direction',()=>{
  for(const step of [1,.1,.001,.000001]){
    for(const sign of [-1,1]){
      assert.ok(distance(spread(9,0),spread(9,sign*step))<step)
      assert.ok(distance(spread(0,0,0,0,-7),spread(0,0,0,sign*step,-7))<1.25*step)
    }
  }
})

test('a single spread retains the existing support ratios and side overrides',()=>{
  for(const [i,id] of toes.entries())for(const angle of [-7,9]){
    const angles=digitAngles({[id+'Spread']:angle,right:{[id+'Spread']:0}})
    const expected=toes.map((_,j)=>angle*(j-i)<0?0:angle*(angle>0?1.23:1.30)**Math.abs(j-i))
    assert.ok(distance(yaws(angles),expected)<1e-10)
    assert.deepEqual(yaws(angles,'r'),[0,0,0,0,0])
  }
})

test('opposed spreads stay ordered through contact, release and mirroring',()=>{
  for(const baseline of [[9,0,0,0,-7],[3,-6,5,-3,1],[-2,5,0,0,-1],[0,0,0,0,0]]){
    for(let i=0;i<5;i++){
      let prev
      for(let k=-70;k<=90;k++){
        const values=baseline.slice()
        values[i]=k/10
        const pose=digitAngles(controls(values))
        const yaw=yaws(pose)
        assert.deepEqual(yaw,yaws(pose,'r'))
        for(let j=1;j<5;j++)assert.ok(yaw[j]>=yaw[j-1])
        if(prev)assert.ok(distance(yaw,prev)<.5)
        prev=yaw
      }
    }
  }
  assert.ok(distance(spread(7,-7),[0,0,0,0,0])<1e-10)
  assert.deepEqual(spread(-4,-2,0,2,4),[-4,-2,0,2,4])
})
