import test from 'node:test'
import assert from 'node:assert/strict'
import {rig} from '../../scripts/qa/shape.mjs'
import {stateFor} from '../../src/app/runtime.js'
import {calculate,project} from '../../src/app/models.js'
import {normalizeProject} from '../../src/app/storage.js'
import {addGarmentPreset,presetRegions} from '../../src/clothing/atelier.js'
import {changeTop} from '../../src/clothing/outfits.js'
import {createLayer,underLayer} from '../../src/clothing/layers.js'
import {refitStretch,project as projectCloth} from '../../src/clothing/stretch-fit.js'
import {garmentPreview} from '../../src/clothing/tailored.js'
import {Group,Mesh,BoxGeometry} from 'three'
import {bodyColliders} from '../../src/clothing/cloth-contact.js'
import {waistHeight} from '../../src/clothing/pattern-fit.js'
import {normalizeWardrobe,packWardrobe,resetRegion} from '../../src/clothing/wardrobe.js'

test('new Petite projects start dressed, while saved projects retain their chosen layers',()=>{
  const state=stateFor('asian','epic'),w=state.wardrobe
  const [top,shorts]=w.items
  assert.deepEqual(w.items.map(i=>i.type),['sandTop','sandShorts'])
  assert.equal(state.look.clothing,true)
  assert.equal(w.selected,top.id)
  assert.deepEqual(normalizeWardrobe(packWardrobe(w)),w)
  assert.equal(normalizeProject(project('asian')).wardrobe?.items.length??0,0)
  const original=structuredClone(shorts.regions)
  shorts.regions.binding.material.color='#ff0000'
  const sweater=addGarmentPreset(state,'sweater')
  assert.equal(top.visible,false)
  assert.equal(shorts.visible,true)
  changeTop(w,top.id)
  assert.equal(sweater.visible,false)
  assert.equal(shorts.regions.binding.material.color,'#ff0000')
  resetRegion(shorts,'whole',presetRegions(shorts))
  assert.deepEqual(shorts.regions,original)
  addGarmentPreset(state,'pleats')
  assert.equal(shorts.visible,false)
  const layer=underLayer(state.look,w.items)
  assert.equal(layer.meshTop,true)
  assert.ok(!layer.meshShorts)
  const next=addGarmentPreset(state,'sandShorts')
  assert.notEqual(next.id,shorts.id)
  assert.deepEqual(w.items.filter(i=>i.visible),[top,next])
})

test('loose folds follow the body outside the collision radius without being pushed into contact',()=>{
  const points=new Float32Array([0,1,.2]),saved=points.slice(),contacts=new Float32Array(3)
  const tree={closest:(x,y,z,radius)=>radius>.12,face:18,u:.25,v:.5,dx:0,dy:0,dz:-.12,nx:0,ny:0,nz:1}
  projectCloth(tree,points,contacts)
  assert.deepEqual([...contacts],[18,.25,.5])
  assert.deepEqual(points,saved)
})

test('a loose garment follows the preview and restores its fitted geometry on release',async t=>{
  const body=await rig(),frame=calculate(body,stateFor('asian','epic'))
  const group=new Group(),mesh=new Mesh(new BoxGeometry(.4,.4,.25).translate(0,1.1,0))
  group.add(mesh)
  t.after(()=>{mesh.geometry.dispose();mesh.material.dispose()})
  const {position,normal}=mesh.geometry.attributes,p=position.array,n=normal.array
  const follow=garmentPreview(body,frame,frame.positions,[group])
  const delta=new Float32Array(frame.positions.length).fill(.025)
  for(const scale of [1,-1,0]){
    follow({delta,scale})
    assert.ok(position.array.every((v,i)=>Math.abs(v-p[i]-.025*scale)<1e-6))
    assert.ok(normal.array.every(Number.isFinite))
  }
  follow()
  assert.equal(position.array,p)
  assert.equal(normal.array,n)
})

test('stretch preview keeps the fitted buffers intact and only publishes the latest cut',async t=>{
  const jobs=[],original=globalThis.Worker
  globalThis.Worker=class {
    postMessage(input){this.input=structuredClone(input);jobs.push(this)}
    terminate(){this.stopped=true}
  }
  t.after(()=>{if(original)globalThis.Worker=original;else delete globalThis.Worker})
  const body=await rig(),s=stateFor('asian','epic'),item=s.wardrobe.items[0]
  let frame=calculate(body,s)
  const piece=createLayer(body,item,frame,0,()=>frame)
  t.after(()=>piece.dispose())
  piece.update(frame,item,0)
  const g=piece.group.children[0].geometry
  for(const amount of [-15,-9]){
    const start=frame.positions.slice(),saved=piece.positions.slice()
    s.detail.abdomen=amount
    frame=calculate(body,s)
    const delta=frame.positions.map((x,i)=>x-start[i])
    piece.previewSurface({delta,scale:1})
    assert.deepEqual(piece.positions,saved)
    assert.notDeepEqual(g.attributes.position.array,saved)
    piece.update(frame,item,0)
  }
  assert.equal(jobs.length,2)
  assert.ok(jobs[0].stopped)
  const {body:b,ref,item:settings}=jobs[1].input
  jobs[1].onmessage({data:refitStretch(b,ref,settings)})
  jobs[0].onmessage({data:null})
  const fresh=createLayer(body,item,frame,0,()=>frame)
  t.after(()=>fresh.dispose())
  fresh.update(frame,item,0)
  for(const key of ['position','normal','uv','occlusion']){
    assert.deepEqual(g.attributes[key].array,fresh.group.children[0].geometry.attributes[key].array)
  }
})

test('Sand panels keep finite relief, a close rear fit and the same topology when posed',async()=>{
  const body=await rig(),s=stateFor('asian','epic'),frame=calculate(body,s)
  const tree=bodyColliders(body,frame)[0].tree
  const pieces=s.wardrobe.items.map(item=>{
    const piece=createLayer(body,item,frame,0,()=>frame)
    piece.update(frame,item,0)
    assert.ok(!piece.bakeInput)
    const mesh=piece.group.children[0],g=mesh.geometry
    for(const a of Object.values(g.attributes))assert.ok(a.array.every(Number.isFinite))
    const regions=mesh.material.map(m=>m.name)
    assert.ok(regions.includes('snaps'))
    assert.ok(regions.includes(item.type==='sandTop'?'cuffs':'binding'))
    assert.ok(g.attributes.occlusion.array.some(v=>v>.2))
    if(item.type==='sandShorts'){
      const {start,count}=g.groups[regions.indexOf('jersey')]
      const p=piece.positions,waist=waistHeight(frame),gaps=[]
      for(const i of new Set(g.index.array.subarray(start,start+count))){
        const x=p[3*i],y=p[3*i+1],z=p[3*i+2]
        if(Math.abs(x)<.05||Math.abs(x)>.14||z>-.045||waist-y<.22)continue
        assert.ok(tree.closest(x,y,z,.04,null))
        gaps.push(Math.hypot(tree.dx,tree.dy,tree.dz))
      }
      assert.ok(gaps.length>100)
      assert.ok(gaps.sort((a,b)=>a-b)[Math.floor(gaps.length*.9)]<.007)
    }
    return {piece,item,g,original:piece.positions.slice()}
  })
  for(const pose of ['relaxed','a']){
    const posed=calculate(body,{...s,pose})
    for(const {piece,item,g,original} of pieces){
      piece.update(posed,item,0)
      assert.equal(piece.group.children[0].geometry,g)
      assert.ok(piece.positions.every(Number.isFinite))
      assert.ok(piece.positions.some((x,i)=>Math.abs(x-original[i])>.001))
    }
  }
  for(const {piece} of pieces)piece.dispose()
})
