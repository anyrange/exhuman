import assert from 'node:assert/strict'
import {test} from 'node:test'
import {rig} from '../support/shape.mjs'
import {calculate,project} from '../../src/app/models.ts'
import {applyPetiteFit} from '../../src/survey/petite-fit.ts'
import {createGarment} from '../../src/clothing/wardrobe.ts'
import {applyKnifePleats} from '../../src/clothing/pleated-skirt.ts'
import {meshPattern,normalizePattern} from '../../src/clothing/pattern.ts'
import {createLoose} from '../../src/clothing/loose.ts'
import {drapeKey} from '../../src/clothing/drape.ts'
const body=await rig(),frame=calculate(body,applyPetiteFit(project('asian')))
function make(settings={}){
  const item=applyKnifePleats(createGarment('skirt'))
  Object.assign(item.pattern.pleats,settings)
  const pattern=meshPattern(item.pattern,{body,frame,item})
  return {pattern,item}
}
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
function settleTies(settings){
  const {item}=make(settings),piece=createLoose(body,item,frame)
  try{
    piece.update(frame,item,0)
    const {request}=piece.settleInput()
    return {request,tacks:request.ties.filter(t=>t[2]===500),creases:request.ties.filter(t=>t[2]!==500)}
  }finally{piece.dispose()}
}
test('settling holds the pressed creases and the stitches of the pleats, and lets go of both at zero',()=>{
  const full=settleTies(),{request,creases,tacks}=full
  assert.equal(creases.length,make().pattern.creases.length)
  assert.ok(creases.every(([a,b,k])=>a!==b&&k===5+300*.85))
  assert.ok(tacks.length>0)
  const pins=new Set(request.pins)
  assert.ok(tacks.every(([a,b])=>!pins.has(a)&&!pins.has(b)))
  assert.equal(request.shape,1)
  const plain=settleTies({press:0,stitch:0})
  assert.equal(plain.request.ties.length,0)
  assert.deepEqual(plain.request.indices,request.indices)
  assert.ok(settleTies({stitch:35}).tacks.length<tacks.length)
})
