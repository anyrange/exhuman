import test from 'node:test'
import assert from 'node:assert/strict'
import {read,rig} from '../support/shape.mjs'
import {calculate,project} from '../../src/app/models.ts'
import {HEAD} from '../../src/head/archive.ts'
import {readClip} from '../../src/motion/clip.ts'
import {loadRoutine} from '../../src/motion/routines.ts'
import {animateIdentity} from '../../src/motion/frame.ts'
import {createDynamics} from '../../src/dynamics/engine.ts'
import {encodePreview} from '../../src/motion/preview-encode.ts'
import {faceReference,refitPreviewFace} from '../../src/motion/preview-face.ts'
import {previewInput} from '../../src/motion/preview-input.ts'
import {faceKey,previewKey} from '../../src/motion/preview-store.ts'
import {createGarment} from '../../src/clothing/wardrobe.ts'
import {createLayer} from '../../src/clothing/layers.ts'

const diff=(a,b)=>a.reduce((m,v,i)=>Math.max(m,Math.abs(v-b[i])),0)
test('facial edits preserve garment jobs and reuse physics with the new animated face',async t=>{
  const root=await rig()
  await root.enableHead({bytes:await read('public/head/model-v1.bin')})
  globalThis.document={baseURI:'http://localhost/'};t.after(()=>{delete globalThis.document})
  const s=project('asian')
  const model=calculate(root,s)
  const input=m=>structuredClone(previewInput({runtime:{root},model:m,s},'standard'))
  const first=input(model)
  const clip=await loadRoutine('standard',async id=>readClip(id,await read('public/motion/'+id+'.fmo')),first.db.raw)
  function sample(m){
    const actor=animateIdentity(root,m,s,clip,{ground:false})
    const frame=createDynamics(root,m).step(actor.pose(1.6),s.dynamics,{},1.6)
    return encodePreview()(frame,[])
  }
  const old=sample(model),original=old.positions[0].slice()
  const garments=['skirt','sweater'].map(type=>{
    const item=createGarment(type),piece=createLayer(root,item,model,0)
    piece.update(model,item,0)
    t.after(()=>piece.dispose())
    return {piece,item,key:piece.settleInput().key}
  })
  let next
  for(const key of ['upperLip','lowerLip','noseWidth','eyeSize']){
    s.head.values[key]=65
    next=calculate(root,s)
    for(const {piece,item,key:settled} of garments){
      piece.update(next,item,0)
      assert.equal(piece.settleInput().key,settled,item.type+' invalidated by '+key)
    }
  }
  const updated=input(next)
  const refit=refitPreviewFace(updated,faceReference(first.model,first.body))
  refit(old)
  const expected=sample(next)
  assert.ok(diff(old.positions[0],original)>.0003)
  assert.deepEqual(old.positions[0].subarray(HEAD*3),original.subarray(HEAD*3))
  for(let i=0;i<=5;i++){
    const error=diff(old.positions[i],expected.positions[i])
    assert.ok(error<.00001,'part '+i+' error '+error)
  }
  assert.notEqual(await faceKey(first),await faceKey(updated))
  assert.notEqual(await previewKey(first,{},true),await previewKey(updated,{},true))
  assert.equal(await previewKey(first,{}),await previewKey(updated,{}))
  const seam=updated.body.anchor.findIndex((y,i)=>i%3===1&&y<1.46)-1
  assert.ok(seam>=0&&seam<HEAD*3)
  updated.model.restPositions[seam]=first.model.restPositions[seam]+3e-9
  assert.equal(await previewKey(first,{}),await previewKey(updated,{}))
  updated.model.restPositions[seam]+=.01
  assert.notEqual(await previewKey(first,{}),await previewKey(updated,{}))
  updated.model.restPositions[seam]=first.model.restPositions[seam]
  updated.model.restPositions[HEAD*3]+=.01
  assert.notEqual(await previewKey(first,{}),await previewKey(updated,{}))
})
