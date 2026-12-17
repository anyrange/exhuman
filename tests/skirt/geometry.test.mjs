import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import {resolveAsset} from '../../services/epic-paths.mjs'
import { Color } from 'three'
import { loadEpic, presets } from '../../src/epic/index.js'
import { loadPoseSkin } from '../../src/posing/skin.js'
import { createSkirt } from '../../src/skirt/index.js'

const file=path=>readFile(resolveAsset('public/'+path))
const body=await loadEpic({bytes:await file('epic/form-v1.bin'),
  poseSkin:await loadPoseSkin({bytes:await file('posing/skin-v1.bin')})})

test('The fitted skirt keeps matching UV seams, normals and Epic joint weights',()=>{
  const skirt=createSkirt(body)
  const {geometry,material}=skirt.group.children[0]
  assert.equal(material.transparent,false)
  assert.ok(material.normalMap && material.map)
  const {position:p,normal:n,uv,skinIndex:id,skinWeight:w}=geometry.attributes
  assert.ok(id.array instanceof Uint16Array)
  assert.equal(id.itemSize,4)
  assert.equal(w.itemSize,4)
  assert.ok(geometry.index.array.every(i=>i<p.count))
  for(const [targets,pose,length] of [[{},'study',0],[{7:105},'squat',-1],[{0:160},'relaxed',0],[{4:62},'stride',1]]){
    skirt.update(body.evaluate({...presets.asian,...targets},pose),{length})
    assert.ok(p.array.every(Number.isFinite))
    const width=uv.array.findIndex((x,i)=>!(i%2)&&i>0&&x===0)/2
    assert.ok(width>0 && p.count%width===0)
    for(let i=0;i<p.count;i++){
      assert.ok(Math.abs(Math.hypot(n.getX(i),n.getY(i),n.getZ(i))-1)<1e-5)
      let total=0
      for(let k=0;k<4;k++){
        assert.ok(id.getComponent(i,k)<body.jointNames.length)
        const weight=w.getComponent(i,k)
        assert.ok(weight>=0)
        total+=weight
      }
      assert.ok(Math.abs(total-1)<1e-5)
      if(i%width===0)for(const attr of [p,n,w]){
        for(let k=0;k<attr.itemSize;k++)
          assert.ok(Math.abs(attr.getComponent(i,k)-attr.getComponent(i+width-1,k))<1e-6)
      }
    }
  }
  skirt.dispose()
  assert.equal(skirt.group.children.length,0)
})

test('Changing the hem length preserves the waistband and draw-mode changes preserve the shape',()=>{
  const skirt=createSkirt(body)
  const figure=body.evaluate(presets.asian,'study')
  const {geometry,material}=skirt.group.children[0]
  skirt.update(figure,{length:-1})
  const short=geometry.boundingBox.clone()
  skirt.update(figure,{length:1,mode:'wire'})
  assert.ok(material.wireframe)
  assert.ok(geometry.boundingBox.min.y<short.min.y-.065)
  assert.ok(Math.abs(geometry.boundingBox.max.y-short.max.y)<.001)
  const long=geometry.attributes.position.array.slice()
  skirt.update(figure,{length:1,mode:'studio',trim:new Color(0xffffff)})
  assert.ok(!material.wireframe)
  assert.deepEqual(geometry.attributes.position.array,long)
  assert.ok(geometry.attributes.color.array.every(v=>v>=0&&v<=1))
  skirt.dispose()
})
