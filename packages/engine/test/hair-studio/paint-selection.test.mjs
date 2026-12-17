import test from 'node:test'
import assert from 'node:assert/strict'
import {settings,accentMask,validateGroom} from '../../src/hair-studio/curves.js'
import {paintSelectedGuides,paintSelection} from '../../src/hair-studio/paint-selection.js'

const styled={zones:Uint8Array.of(1,1,2,3,2,2),holds:Float32Array.of(.8,.2,.95,.1,.1,.1)}

test('fills require a group or section, respect their intersection and ignore the camera',()=>{
  const groom=settings()
  const ui={tool:'Tint',strength:50,singleGuide:true,brushDepth:1}
  assert.equal(paintSelectedGuides(groom,styled,ui),0)
  assert.equal(paintSelectedGuides(groom,styled,{...ui,zone:1,guideFilter:new Set()}),0)
  assert.equal(paintSelectedGuides(groom,styled,{...ui,guideFilter:new Set([9])}),0)
  assert.deepEqual(groom.edits,[])
  ui.zone=2
  ui.guideFilter=new Set([4,1,2])
  assert.equal(paintSelectedGuides(groom,styled,ui),2)
  assert.deepEqual(groom.edits[0].hits,[[2,.5],[4,.5]])
  assert.equal(paintSelectedGuides(groom,styled,{...ui,tool:'Untint'}),2)
  assert.equal(accentMask(groom)[2],.25)
  assert.equal(paintSelectedGuides(groom,styled,{...ui,tool:'Untint',strength:100}),2)
  assert.equal(paintSelectedGuides(groom,styled,{...ui,tool:'Untint',strength:100}),0)
  assert.equal(groom.edits.length,3)
  validateGroom(groom,false)
})

test('Pin never replaces a stronger hold or repeats an earlier stroke',()=>{
  const groom=settings(),ui={tool:'Pin',zone:1,strength:75}
  const before=styled.holds.slice()
  assert.equal(paintSelectedGuides(groom,styled,ui),1)
  assert.deepEqual(groom.edits[0].hits,[[1,.75]])
  assert.equal(paintSelectedGuides(groom,styled,ui),0)
  assert.equal(paintSelectedGuides(groom,styled,{...ui,strength:50}),0)
  assert.equal(groom.edits.length,1)
  assert.deepEqual(styled.holds,before)
  validateGroom(groom,false)
})

test('root variation is stable by guide even across partial fills, reordered groups and previous offsets',()=>{
  const groom=settings(),ui={tool:'Roots',zone:2,rootShift:24,rootVariation:20,strength:5}
  assert.equal(paintSelectedGuides(groom,styled,ui),3)
  const before=groom.rootOffsets
  assert.equal(groom.strandDetail,true)
  const values=[2,4,5].map(id=>before[id])
  assert.equal(new Set(values).size,3)
  assert.ok(values.every(value=>value>=4&&value<=44))
  assert.equal(paintSelectedGuides(groom,styled,ui),0)
  assert.equal(groom.rootOffsets,before)
  const second=settings(),guideFilter=new Set([5,2])
  paintSelectedGuides(second,styled,{...ui,guideFilter,rootShift:-65})
  paintSelectedGuides(second,styled,{...ui,guideFilter})
  assert.equal(second.rootOffsets[2],before[2])
  assert.equal(second.rootOffsets[5],before[5])
  assert.equal(second.rootOffsets[4],0)
  assert.deepEqual(groom.edits,[])
  validateGroom(JSON.parse(JSON.stringify(groom)),false)
})

test('default root fill writes exact offsets, clamps extremes and removes the last cleared offset',()=>{
  const groom=settings(),ui={tool:'Roots',zone:1,rootShift:-47}
  paintSelectedGuides(groom,styled,ui)
  assert.deepEqual(groom.rootOffsets.slice(0,3),[-47,-47,0])
  for(const rootShift of [120,-120]){
    paintSelectedGuides(groom,styled,{...ui,rootShift,rootVariation:40})
    validateGroom(groom,false)
  }
  assert.equal(paintSelectedGuides(groom,styled,{...ui,rootShift:0}),2)
  assert.ok(!Object.hasOwn(groom,'rootOffsets'))
  assert.equal(paintSelectedGuides(groom,styled,{...ui,rootShift:0}),0)
})

function panel(t,ui){
  const inputs=[],watchers=[],groom=settings(),commits=[]
  function el(tag){
    const node={append(){},appendChild(){},setAttribute(k,v){this[k]=v},addEventListener(){},
      style:{setProperty(){}},classList:{toggle(){}},querySelectorAll:()=>[]}
    if(tag==='input')inputs.push(node)
    return node
  }
  globalThis.document={createElement:el,createElementNS:el}
  t.after(()=>{delete globalThis.document})
  const studio={styled,root:{visible:true}}
  const ctx={s:{look:{groom}},stage:{figure:{studio}},watch(fn){watchers.push(fn);fn()},refresh(){for(const fn of watchers)fn()},
    notify(){},edit(write,phase){commits.push(phase);write(this.s)}}
  const controls=[]
  paintSelection(ctx,ui,{append(...items){controls.push(...items)}})
  return {button:controls.at(-2),hint:controls.at(-1),track:inputs.find(v=>v.type==='range'),ctx,groom,commits}
}

test('the panel follows group changes and creates exactly one undo checkpoint for a changed fill',t=>{
  const ui={tool:'Tint',strength:100}
  const {button,hint,ctx,groom,commits}=panel(t,ui)
  assert.equal(button.disabled,true)
  ui.guideFilter=new Set([1,2,3])
  ctx.refresh()
  assert.equal(button.disabled,false)
  assert.match(hint.textContent,/3 guides/)
  button.onclick()
  button.onclick()
  assert.deepEqual(commits,['commit'])
  assert.equal(groom.edits[0].hits.length,3)
  ctx.s.look.groom=settings()
  button.onclick()
  assert.deepEqual(commits,['commit'])
})

test('the variation slider changes only the next fill and never the style by itself',t=>{
  const ui={tool:'Roots',rootShift:20}
  const {button,track,ctx,groom,commits}=panel(t,ui)
  assert.equal(track.disabled,true)
  assert.equal(track.value,0)
  ui.zone=2
  ctx.refresh()
  assert.equal(track.disabled,false)
  track.value=40
  track.oninput()
  track.onchange()
  assert.equal(ui.rootVariation,40)
  assert.equal(commits.length,0)
  assert.deepEqual(groom,settings())
  button.onclick()
  assert.deepEqual(commits,['commit'])
  assert.notEqual(groom.rootOffsets[2],groom.rootOffsets[4])
  button.onclick()
  assert.deepEqual(commits,['commit'])
})
