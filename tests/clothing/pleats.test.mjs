import assert from 'node:assert/strict'
import {test} from 'node:test'
import {rig} from '../../scripts/qa/shape.mjs'
import {calculate,project} from '../../src/app/models.js'
import {applyPetiteFit} from '../../src/survey/petite-fit.js'
import {createGarment} from '../../src/clothing/wardrobe.js'
import {applyKnifePleats} from '../../src/clothing/pleated-skirt.js'
import {meshPattern,normalizePattern} from '../../src/clothing/pattern.js'
import {garmentInput} from '../../src/clothing/nedo.js'
import {drapeKey} from '../../src/clothing/drape.js'
const body=await rig(),frame=calculate(body,applyPetiteFit(project('asian')))
function make(settings={}){
  const item=applyKnifePleats(createGarment('skirt'))
  Object.assign(item.pattern.pleats,settings)
  const pattern=meshPattern(item.pattern,{body,frame,item})
  return {pattern,item,poses:[pattern.positions]}
}
const packet=(...parts)=>garmentInput(body,[frame.positions],parts)
test('old knife blocks acquire editable construction settings and invalidate old fits',()=>{
  const {item}=make()
  const p=structuredClone(item.pattern)
  delete p.pleats.stitch
  delete p.pleats.hem
  assert.deepEqual(normalizePattern(p,'skirt',true).pleats,item.pattern.pleats)
  for(const key of ['stitch','hem','press']){
    const copy=structuredClone(item.pattern)
    copy.pleats[key]=0
    assert.notEqual(drapeKey('x',item,copy),drapeKey('x',item))
    assert.equal(normalizePattern(copy,'skirt',true).pleats[key],0)
  }
})
test('opposing folds follow the sewn indices on each panel and are independent of initial pose',()=>{
  const a=make(),b=make()
  b.poses=[b.pattern.positions.map((x,i)=>i%3===2?0:x)]
  const {input,maps}=packet(a,b)
  const n=a.pattern.creases.length
  assert.equal(input.folds.length,n*2)
  const offset=Math.max(...maps[0])+1
  for(let k=0;k<n;k++){
    const [l,r,i,j,angle,press]=input.folds[k]
    assert.deepEqual(input.folds[k+n],[l+offset,r+offset,i+offset,j+offset,angle,press])
    assert.equal(press,.85)
    if(a.pattern.uv[2*a.pattern.creases[k][1]+1]===0&&k%2===0){
      assert.ok(Math.abs(angle)>1)
      assert.ok(angle*input.folds[k+1][4]<0)
    }
  }
  assert.ok(input.tacks.length>0)
  for(const [i,j,length,k] of input.tacks){
    assert.equal(i<offset,j<offset)
    assert.ok(length>0&&k>0)
    assert.ok(!input.pins.includes(i)&&!input.pins.includes(j))
  }
})
test('stitches stop below waistband, hem reinforces the edge only and all three controls turn off',()=>{
  const a=make(),b=make({press:0,stitch:0,hem:0})
  const {input,maps}=packet(a)
  const plain=packet(b).input
  assert.ok(!plain.folds&&!plain.tacks)
  assert.deepEqual(input.indices,plain.indices)
  assert.deepEqual(input.pins,plain.pins)
  assert.equal(input.positions,plain.positions)
  for(const [i,j] of input.tacks)for(const id of [i,j]){
    assert.ok(Math.abs(a.pattern.rest2d[2*maps[0].indexOf(id)+1])<.135)
  }
  const hem=maps[0][a.pattern.uv.findIndex((v,i)=>i%2&&v===0) >> 1]*4
  assert.ok(input.fabric[hem]>plain.fabric[hem])
  assert.ok(input.fabric[hem+1]>plain.fabric[hem+1])
  assert.deepEqual(input.fabric.slice(0,4),plain.fabric.slice(0,4))
  assert.ok(packet(make({stitch:35})).input.tacks.length<input.tacks.length)
})
