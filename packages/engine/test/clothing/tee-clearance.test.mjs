import test from 'node:test'
import assert from 'node:assert/strict'
import {rig} from '../support/shape.mjs'
import {calculate,project} from '../../src/app/models.ts'
import {createGarment} from '../../src/clothing/wardrobe.ts'
import {createTailored} from '../../src/clothing/tailored.ts'
import {bodyColliders} from '../../src/clothing/cloth-contact.ts'
import {waistHeight} from '../../src/clothing/pattern-fit.ts'

const body=await rig()
const state=project('neutral')
// Synthetic broad shoulders (42.5 cm), 42 cm neck, 180 cm stature.
state.targets={0:180,1:95,4:79,7:94,8:86,10:42,11:53,17:29.5,21:42.5,25:26.5,28:-1.3,29:0}
state.pose='relaxed'
const model=calculate(body,state)
const waist=waistHeight(model)
for(const [type,regions] of [['tourTee',['back','front']],['knitCrew',['neck','body']],['longTee',['body']]]){
  test(type+' clears a broad torso in relaxed pose',t=>{
    const item=createGarment(type)
    if(type==='longTee')item.regions.whole.fit.length=180
    const piece=createTailored(body,item,{identity:()=>model})
    t.after(()=>piece.dispose())
    piece.update(model,item,0)
    const tree=bodyColliders(body,model)[0].tree
    const mesh=piece.group.children[0],g=mesh.geometry,p=piece.positions
    for(const region of regions){
      const {start,count}=g.groups.find(part=>mesh.material[part.materialIndex].name===region)
      let sampled=0
      for(const id of new Set(g.index.array.subarray(start,start+count))){
        const i=id*3,h=p[i+1]-waist
        if(type==='longTee'?h>-.09:h<.17)continue
        assert.ok(tree.closest(p[i],p[i+1],p[i+2],.2,null))
        const gap=tree.dx*tree.nx+tree.dy*tree.ny+tree.dz*tree.nz
        // Extended jersey needs space for a waistband under the shirt.
        assert.ok(gap>(type==='longTee'?.005:0),region+' gap in metres: '+gap)
        sampled++
      }
      assert.ok(sampled>500,region+' has too few samples')
    }
  })
}
