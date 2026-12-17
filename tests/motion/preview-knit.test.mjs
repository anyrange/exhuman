import {test} from 'node:test'
import assert from 'node:assert/strict'
import {encodePreview} from '../../src/motion/preview-encode.js'
import {joinSections,previewDecoder} from '../../src/motion/preview-decode.js'
import {openPreview} from '../../src/motion/preview-cache.js'
import {validKnitTrack} from '../../src/motion/preview-layout.js'
import {splitPreview} from '../../src/motion/preview-store.js'
import {prepareStreamBody} from '../../src/motion/sitting-store.js'
import {rig} from '../../scripts/qa/shape.mjs'
import {applyPetiteFit} from '../../src/survey/petite-fit.js'
import {project,calculate} from '../../src/app/models.js'
import {createFitted} from '../../src/clothing/fitted.js'
import {addGarmentPreset} from '../../src/clothing/atelier.js'

const vector=x=>Float32Array.of(x,0,0)
const triangle=x=>Float32Array.of(x,0,0,x,1,0,x,0,1)
const body={anchor:triangle(0),triangles:Uint32Array.of(0,1,2)}
const attribute=(array,itemSize=1)=>({array,itemSize,count:array.length/itemSize})
function section(supports=[[0,2]]){
  const encode=encodePreview()
  const meshes=supports.map((ids,id)=>{
    const geometry={index:attribute(body.triangles),groups:[],attributes:{},userData:{}}
    if(ids)geometry.userData.waleIndices=Uint32Array.from(ids)
    return {mesh:{geometry,material:[]},id}
  })
  return x=>{
    const head=Object.fromEntries(['anchor','teeth','eyeLeft','eyeRight','lashes','raw'].map(k=>[k,vector(x)]))
    const frame={head,positions:triangle(x),joints:vector(x),rotations:Float32Array.of(0,0,0,1),dynamics:{loads:[0,0]}}
    for(const {mesh,id} of meshes){
      const a=mesh.geometry.attributes,y=x+id
      a.position=attribute(triangle(x),3)
      a.strain=attribute(vector(y))
      if(supports[id]){
        a.ankleRest=attribute(triangle(0),3)
        a.knitMagnitude=attribute(Float32Array.of(y,y,y))
        a.waleStrain=attribute(Float32Array.of(-y,0,y))
      }
    }
    return encode(frame,meshes)
  }
}

test('both knit signals blend across overlapping sections, subframes, loops and the next take page',()=>{
  const one=section(),two=section()
  const {samples,layouts}=joinSections([{start:0,samples:[one(6),one(0)]},{start:1,samples:[two(4),two(6)]}],1)
  assert.equal(layouts.length,1)
  const expected=x=>Float32Array.of(x,x,x,-x,x)
  assert.deepEqual(samples[0].knit,expected(2))
  const decode=previewDecoder(body,samples,layouts,2)
  const frame=decode({index:.5})
  assert.deepEqual(frame.knit,expected(3))
  assert.equal(frame.knit.buffer,frame.buffer)
  const wrap=decode({index:3,buffer:frame.buffer})
  assert.equal(wrap.buffer,frame.buffer)
  assert.deepEqual(wrap.knit,expected(4))
  const boundary=joinSections([{samples:[two(10)]}],0).samples[0]
  const joined=decode({index:1,boundary})
  assert.deepEqual(joined.knit,expected(6))
  assert.equal(joined.strain[0][0],6)
  assert.throws(()=>decode({index:1,boundary:{...boundary,knit:undefined}}),/knit/)
})

test('mixed outfits pack only the active knit channels in mesh order',()=>{
  assert.equal(section([null])(1).knit,undefined)
  const mixed=section([[0],null,[],[2]])(1)
  assert.deepEqual(mixed.knit,Float32Array.of(1,1,1,-1,3,3,3,4,4,4,4))
  const {samples,layouts}=joinSections([{samples:[mixed]}],0)
  assert.ok(validKnitTrack(samples,layouts))
  assert.deepEqual(previewDecoder(body,samples,layouts,1)({index:0}).knit,mixed.knit)
})

test('same-size incompatible layouts cannot share or blend knit keys',()=>{
  for(const change of [
    (l,m)=>m.id='second',
    (l,m)=>m.index.reverse(),
    (l,m)=>m.waleIndices[0]=1,
    (l,m)=>m.attributes.ankleRest.array[1]=1,
    (l,m)=>delete m.attributes.strain,
    l=>l.mask=Uint8Array.of(1,0,0)
  ]){
    const one=section(),two=section(),a=one(1),b=two(7),extra=two(7)
    change(b.layout,b.layout.meshes[0])
    const {samples,layouts}=joinSections([{start:0,samples:[one(1),a]},{start:1,samples:[extra,b]}],1)
    assert.equal(layouts.length,2)
    assert.equal(samples[0].knit[0],1)
  }
})

test('knit stays with the dressed body and malformed samples invalidate derived data',()=>{
  const encode=section()
  const data=joinSections([{samples:[encode(0),encode(2)]}],0)
  const {samples,layouts}=data
  assert.ok(validKnitTrack(samples,layouts))
  assert.deepEqual(splitPreview(samples).base[1].knit,samples[1].knit)
  prepareStreamBody(data)
  assert.ok(validKnitTrack(data.packedBody.samples,layouts))
  assert.deepEqual(data.packedBody.samples[1].knit,samples[1].knit)
  for(const knit of [undefined,new Float32Array(4),new Uint32Array(5)])
    assert.equal(validKnitTrack([samples[0],{...samples[1],knit}],layouts),false)
  for(const ids of [[0,0],[0,3],[2,0]]){
    layouts[0].meshes[0].waleIndices.set(ids)
    assert.equal(validKnitTrack(samples,layouts),false)
  }
})

test('the fitted ankle, including both seam copies, matches live flexion, pointing and release in the player',async t=>{
  const actor=await rig(),state=applyPetiteFit(project('asian')),item=addGarmentPreset(state,'tights')
  const garment=createFitted(actor,item),encode=encodePreview(),live=[]
  t.after(()=>garment.dispose())
  let model
  const keys=[0,17,-22,0].map(angle=>{
    state.angles.foot_l=[0,0,angle]
    const frame=calculate(actor,state)
    const head=frame.head??Object.fromEntries(['anchor','teeth','eyeLeft','eyeRight','lashes','raw'].map(k=>[k,new Float32Array()]))
    model={...frame,head,dynamics:{loads:[0,0]}}
    garment.update(model,item,1/60)
    const mesh=garment.group.children[0],a=mesh.geometry.attributes
    live.push({wale:a.waleStrain.array.slice(),magnitude:a.knitMagnitude.array.slice()})
    return encode(model,[{id:item.id,mesh}])
  })
  assert.ok(live[1].wale.some((x,i)=>x<-.1&&live[2].wale[i]>.08))
  assert.deepEqual(live[3].wale,live[0].wale)
  const {samples,layouts}=joinSections([{samples:keys}],0)
  assert.equal(layouts.length,1)
  const {count,waleIndices,attributes}=layouts[0].meshes[0]
  assert.ok(waleIndices.length>0&&waleIndices.length<count)
  assert.equal(attributes.waleStrain,undefined)
  assert.equal(attributes.knitMagnitude,undefined)
  assert.equal(samples[0].knit.length,count+waleIndices.length)
  const decode=previewDecoder(actor,samples,layouts,1)
  const client={postMessage(){},release(){}}
  const player=openPreview(actor,model,[item],client,{layouts,fps:30,count:4,length:4/30},decode({index:0}))
  t.after(()=>player.dispose())
  for(let i=0;i<samples.length;i++){
    if(i)client.onmessage({data:decode({index:i})})
    const mesh=player.pose(i/30,true).preview.group.children[0],a=mesh.geometry.attributes
    assert.equal(mesh.castShadow,false)
    assert.deepEqual(a.waleStrain.array,live[i].wale)
    assert.deepEqual(a.knitMagnitude.array,live[i].magnitude)
  }
})
