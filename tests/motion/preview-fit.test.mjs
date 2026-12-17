import {test} from 'node:test'
import assert from 'node:assert/strict'
import {rig} from '../../scripts/qa/shape.mjs'
import {calculate,project} from '../../src/app/models.js'
import {applyPetiteFit} from '../../src/survey/petite-fit.js'
import {createGarment} from '../../src/clothing/wardrobe.js'
import {createTailored} from '../../src/clothing/tailored.js'
import {previewInput} from '../../src/motion/preview-input.js'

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

test('Dynamic takes the settled sweater without mutating the saved drape or using a stale preview',async()=>{
  const {previewOutfit}=await import('../../src/motion/preview-input.js')
  const saved={key:'old'},preview={key:'current',rotations:[0,0,0,1]}
  const item={id:'top',type:'sweater',visible:true,drape:saved}
  const s={wardrobe:{items:[item]},look:{}}
  const record={id:item.id,key:'current',pose:[0,0,0,1],preview}
  const read=()=>previewOutfit(s,[record]).items[0].drape
  assert.equal(read(),preview)
  assert.equal(item.drape,saved)
  record.key='changed'
  assert.equal(read(),saved)
  record.key='current'
  record.pose=[0,0,1,0]
  assert.equal(read(),saved)
})

test('Dynamic settles a missing sweater once and reuses the result for the same pose',async t=>{
  const {prepareSweater}=await import('../../src/motion/preview-sweater.js')
  const body=await rig(),model=calculate(body,applyPetiteFit(project('asian')))
  const item=createGarment('sweater')
  let requests=0
  t.mock.method(globalThis,'fetch',async(url,options)=>{
    assert.equal(url,'/api/clothing/bake')
    requests++
    const input=JSON.parse(options.body)
    assert.equal(input.type,'sweater')
    return Response.json({positions:input.positions})
  })
  await prepareSweater({body,model},item)
  const saved=item.drape
  assert.ok(saved?.offsets.length)
  await prepareSweater({body,model},item)
  assert.equal(item.drape,saved)
  assert.equal(requests,1)
})

test('the viewport checkbox preserves the equipped legacy cuff and settled wardrobe',async()=>{
  const {previewOutfit}=await import('../../src/motion/preview-input.js')
  const state={look:{stockings:48,stockTop:54,clothing:true},wardrobe:{items:[]}}
  const equipped=previewOutfit(state)
  assert.ok(equipped.cuff>0)
  state.look.clothing=false
  assert.deepEqual(previewOutfit(state),equipped)
  state.wardrobe.items.push({type:'stocking',visible:true})
  assert.equal(previewOutfit(state).cuff,null)
})
