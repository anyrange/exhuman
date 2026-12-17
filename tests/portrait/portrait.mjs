// Run from Forma with node --test tests/portrait/portrait.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {resolveAsset} from '../../services/epic-paths.mjs'
import * as T from 'three'
import {loadEpic} from '../../src/epic/index.js'
import {loadPoseSkin} from '../../src/posing/skin.js'
import {createPortrait} from '../../src/portrait/index.js'

const poseSkin=await loadPoseSkin({bytes:readFileSync(resolveAsset('public/posing/skin-v1.bin'))})
const body=await loadEpic({poseSkin,bytes:readFileSync(resolveAsset('public/epic/form-v1.bin'))})
const base={frame:-1,hair:'bun',mode:'studio',skin:new T.Color('#e4b7a6'),hairColor:new T.Color('#302328')}

test('the portrait stays registered to the eyelids and lips across sizes and poses',()=>{
  const portrait=createPortrait(body)
  const landmarks=[9124,3988,7712,3987,7820,4053,8751,3914,7603,3913,7600,3912,8765,3892,2909,2966,2878,2924,2970]
  const v=new T.Vector3(),q=v.clone()
  let worst=0
  try{
    for(const values of Object.values(body.presets)){
      for(const pose of Object.keys(body.poses)){
        const m=body.evaluate(values,pose)
        portrait.update(m,{...base,frame:-m.values[28]*.5})
        for(const id of landmarks){
          v.fromArray(body.anchor,id*3).applyMatrix4(portrait.group.matrix)
          q.fromArray(m.positions,id*3)
          worst=Math.max(worst,1000*v.distanceTo(q))
        }
      }
    }
    assert.ok(worst<.025,'landmark drift in millimetres '+worst)
  }finally{portrait.dispose()}
})

test('pigment is confined to the head and updates only when its inputs change',()=>{
  const portrait=createPortrait(body)
  const m=body.evaluate(body.presets.asian)
  const tint=portrait.tint
  try{
    assert.equal(tint.length,body.anchor.length)
    assert.equal(portrait.update(m,base),true)
    assert.equal(portrait.update(m,base),false)
    assert.equal(portrait.update(m,{...base,mode:'clay'}),false)
    assert.ok(tint.every(x=>Number.isFinite(x)&&x>=0&&x<1.2))
    assert.ok(tint.some(x=>x<.3))
    assert.ok(tint.every((x,i)=>x===1||body.anchor[i-i%3+1]>1.486))
    const original=tint.slice()
    assert.equal(portrait.update(m,{...base,hair:'none',frame:1}),true)
    assert.equal(portrait.tint,tint)
    assert.ok(tint.some((x,i)=>x!==original[i]))
    portrait.update(m,base)
    assert.deepEqual(tint,original)
  }finally{portrait.dispose()}
})

test('Studio leaves the bald portrait underneath its mesh and strands',()=>{
  const portrait=createPortrait(body)
  const m=body.evaluate(body.presets.asian)
  const hairGroup=portrait.group.getObjectByName('Hair')
  try{
    portrait.update(m,{...base,hair:'none'})
    const bald=portrait.tint.slice()
    for(const previous of ['bun','crop']){
      portrait.update(m,{...base,hair:previous})
      assert.equal(hairGroup.children.length,1)
      assert.notDeepEqual(portrait.tint,bald)
      portrait.update(m,{...base,hair:'studio'})
      assert.equal(hairGroup.children.length,0)
      assert.deepEqual(portrait.tint,bald)
    }
  }finally{portrait.dispose()}
})

test('styles export finite geometry and release cached meshes, maps and materials once',()=>{
  const portrait=createPortrait(body)
  const m=body.evaluate(body.presets.asian)
  const disposed=new Map()
  function watch(object){
    if(!object||disposed.has(object))return
    disposed.set(object,0)
    object.addEventListener('dispose',()=>disposed.set(object,disposed.get(object)+1))
  }
  function inspect(obj){
    if(!obj.isMesh)return
    const {geometry:g,material:mat}=obj
    const {position,normal,uv,color}=g.attributes
    assert.ok(g.index.count%3===0&&g.index.array.every(i=>i<position.count))
    assert.equal(position.count,normal.count)
    assert.equal(position.count,uv.count)
    for(const attr of Object.values(g.attributes))assert.ok(attr.array.every(Number.isFinite),obj.name)
    for(let i=0;i<normal.array.length;i+=3){
      const n=normal.array
      assert.ok(Math.abs(Math.hypot(n[i],n[i+1],n[i+2])-1)<.001,obj.name)
    }
    if(color)assert.ok(color.array.every(c=>c>=0&&c<=1),obj.name)
    for(const item of [g,mat,mat.map,mat.normalMap])watch(item)
  }
  const {group}=portrait
  try{
    for(const hair of ['bun','crop','none','bun']){
      for(const mode of ['studio','clay','wire']){
        portrait.update(m,{...base,hair,mode,frame:hair==='crop'?1:-1})
        assert.equal(group.visible,mode!=='wire')
        assert.equal(group.getObjectByName('Brows and lashes').visible,mode==='studio')
        assert.equal(group.getObjectByName('Hair').children.length,hair==='none'?0:1)
        if(mode!=='wire')group.traverseVisible(inspect)
        if(hair!=='none'){
          const colours=group.getObjectByName('Hairline and crown').geometry.attributes.color
          assert.equal(colours.array.every(x=>x===1),mode==='clay')
        }
      }
    }
  }finally{portrait.dispose()}
  assert.equal(group.children.length,0)
  assert.ok(disposed.size>20)
  for(const [resource,count] of disposed)assert.equal(count,1,resource.name)
})
