import {test} from 'node:test'
import assert from 'node:assert/strict'
import {toes} from '../../src/extremities/controls.js'
import {toeLine} from '../../src/extremities/outline.js'

// Two splayed, mirrored feet with uneven MTP placement. Each tip has
// combined proximal and distal weight, and an unrelated web runs farther.
function fixture(digits={}){
  const jointNames=[],restJoints=[],restPositions=[],jointIds=[],weights=[],offsets=[0]
  for(const [side,suffix,sign] of [['left','_l',1],['right','_r',-1]]){
    const point=(along,across)=>[sign*(125+.6*along+.8*across)*.001,.02,(.8*along-.6*across)*.001]
    function joint(name,along,across=0){
      restJoints.push(...point(along,across))
      return jointNames.push(name+suffix)-1
    }
    function vertex(along,across,ids,w){
      restPositions.push(...point(along,across))
      jointIds.push(...ids);weights.push(...w);offsets.push(weights.length)
    }
    joint('foot',0)
    const ball=joint('ball',115)
    for(const [i,id] of toes.entries()){
      const base=[120,113,116,109,105][i],lateral=18*(i-2)
      const key=id+'Length',percent=digits[side]?.[key]??digits[key]??0
      const length=[50,55,44,38,32][i]*(1+percent*.01)
      const a=joint(id+'_01',base,lateral),b=joint(id+'_02',base+length/2,lateral)
      vertex(base+length,lateral,[a,b],[.46,.54])
      vertex(base+length/2,lateral,[a],[1])
      vertex(200,lateral,[a,ball],[.5,.5])
    }
  }
  const body={jointNames,offsets,weights,jointIds,anchor:restPositions.slice()}
  const model={restPositions,restJoints,digits,positions:[],joints:[]}
  return {body,model}
}
const rounded=values=>values.map(x=>+x.toFixed(4))

test('all five toe tips use a common horizontal neutral axis on either side',()=>{
  const {body,model}=fixture()
  for(const side of ['left','right']){
    const line=toeLine(body,model,side)
    assert.deepEqual(rounded(line.map(v=>v.reach)),[170,168,160,147,137])
    assert.deepEqual(rounded(line.map(v=>v.lead)),[0,-2,-10,-23,-33])
    assert.deepEqual(rounded(line.map(v=>v.mmPerPercent)),[.5,.55,.44,.38,.32])
  }
})

test('a longer second toe overtakes the big toe while a side override keeps the other foot unchanged',()=>{
  const {body,model}=fixture({indextoeLength:10,right:{indextoeLength:0}})
  const l=toeLine(body,model,'left'),r=toeLine(body,model,'right')
  assert.deepEqual(rounded([l[1].lead,r[1].lead]),[3.5,-2])
  assert.deepEqual(rounded([l[1].mmPerPercent,r[1].mmPerPercent]),[.55,.55])
})

test('reusing the body with new rest coordinates updates all signed offsets',()=>{
  const {body,model}=fixture()
  const initial=toeLine(body,model,'left')
  const next=fixture({left:{bigtoeLength:-10,ringtoeLength:20}}).model
  const edited=toeLine(body,next,'left')
  assert.deepEqual(rounded(edited.map(v=>v.lead)),[0,3,-5,-10.4,-28])
  assert.deepEqual(rounded(edited.map(v=>v.mmPerPercent)),rounded(initial.map(v=>v.mmPerPercent)))
})
