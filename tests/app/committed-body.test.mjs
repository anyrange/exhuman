import test from 'node:test'
import assert from 'node:assert/strict'
import {rig} from '../../scripts/qa/shape.mjs'
import {calculate,project} from '../../src/app/models.js'
import {committedBody} from '../../src/app/committed-body.js'
import {createGarment} from '../../src/clothing/wardrobe.js'

test('published pressure uses the committed wardrobe and leaves the authored pose untouched',async()=>{
  const root=await rig(),s=project('asian'),model=calculate(root,s)
  const item=createGarment('stocking',{side:'left'})
  s.look.clothing=true
  s.wardrobe={items:[item]}
  const ctx={runtime:{root},model,s}
  const positions=model.positions.slice(),normals=model.normals.slice()
  const worn=committedBody(ctx)
  assert.equal(worn.joints,model.joints)
  assert.equal(worn.rotations,model.rotations)
  assert.notDeepEqual(worn.positions,positions)
  const first=worn.positions.slice()

  item.regions.band.contact.enabled=false
  assert.equal(committedBody(ctx),model)
  // Anchor a committed opening to a real skin sample on the left shin.
  let distance=Infinity,index=0
  for(let i=0;i<root.anchor.length;i+=3){
    const d=(root.anchor[i]-.1)**2+(root.anchor[i+1]-.34)**2+(root.anchor[i+2]-.08)**2
    if(d<distance){distance=d;index=i}
  }
  item.damageBake={version:1,chart:1,generator:1,marks:[{id:1,side:'l',kind:'opening',region:'leg',
    point:Array.from(root.anchor.subarray(index,index+3)),normal:[0,0,1],tangent:[0,1,0],
    width:.04,length:.06,progress:1,seed:42}]}
  const saved=structuredClone(s.wardrobe)
  const frame=committedBody(ctx)
  assert.notDeepEqual(frame.positions,positions)
  assert.deepEqual(committedBody(ctx).positions,frame.positions)
  assert.deepEqual(worn.positions,first)
  assert.deepEqual(s.wardrobe,saved)
  assert.deepEqual(model.positions,positions)
  assert.deepEqual(model.normals,normals)
  s.look.clothing=false
  assert.equal(committedBody(ctx),model)
})
