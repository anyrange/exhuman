import {test} from 'node:test'
import assert from 'node:assert/strict'
import {rig} from '../support/shape.mjs'
import {calculate,project} from '../../src/app/models.ts'
import {applyPetiteFit} from '../../src/survey/petite-fit.ts'
import {createGarment} from '../../src/clothing/wardrobe.ts'
import {createTailored} from '../../src/clothing/tailored.ts'
import {previewInput} from '../../src/motion/preview-input.ts'

test('Dynamic keeps the editor cut when transferring a fitted body to the worker',async t=>{
  const body=await rig(),s=applyPetiteFit(project('asian')),model=calculate(body,s)
  // The headless rig omits the face assets and browser document.
  const root={...body,head:{previewState(){},motionTables(){}}}
  globalThis.document={baseURI:'http://localhost/'};t.after(()=>{delete globalThis.document})
  const input=structuredClone(previewInput({runtime:{root},model:{...model,head:{}},s},'standard'))
  for(const type of ['sweater','jacket']){
    const item=createGarment(type)
    const editor=createTailored(body,item),worker=createTailored(input.body,item)
    editor.update(model,item,0)
    worker.update(input.model,item,0)
    assert.equal(worker.positions.length,editor.positions.length,type+' topology changed')
    assert.ok(editor.positions.every((v,i)=>Math.abs(v-worker.positions[i])<1e-6),type+' resized in Dynamic')
    editor.dispose();worker.dispose()
  }
})

test('the viewport checkbox preserves the equipped legacy cuff and settled wardrobe',async()=>{
  const {previewOutfit}=await import('../../src/motion/preview-input.ts')
  const state={look:{stockings:48,stockTop:54,clothing:true},wardrobe:{items:[]}}
  const equipped=previewOutfit(state)
  assert.ok(equipped.cuff>0)
  state.look.clothing=false
  assert.deepEqual(previewOutfit(state),equipped)
  state.wardrobe.items.push({type:'stocking',visible:true})
  assert.equal(previewOutfit(state).cuff,null)
})
