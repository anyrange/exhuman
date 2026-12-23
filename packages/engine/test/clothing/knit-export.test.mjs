import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import {rig} from '../support/shape.mjs'
import {project,calculate} from '../../src/app/models.ts'
import {createFitted} from '../../src/clothing/fitted.ts'
import {addGarmentPreset} from '../../src/clothing/atelier.ts'
import {garmentMaterials,compactGarment} from '../../src/clothing/export.ts'
import {createGarmentMaterial,garmentUniforms,knitCoverage} from '../../src/clothing/shader.ts'
import {growDamage} from '../../src/clothing/knit-damage.ts'
import {skipWithoutAddon} from '../support/assets.mjs'

function sheet(){
  const g=new T.BufferGeometry()
  // Two rectangular panels share the same grain. Each crosses a slot seam.
  g.setAttribute('position',new T.Float32BufferAttribute([
    -.3,0,0,-.1,0,0,-.3,.2,0,-.1,.2,0,.1,0,0,.3,0,0,.1,.2,0,.3,.2,0
  ],3))
  g.setAttribute('uv',new T.Float32BufferAttribute([0,0,1,0,0,1,1,1,0,0,1,0,0,1,1,1],2))
  g.setAttribute('skinIndex',new T.Uint16BufferAttribute(Array.from({length:32},(_,i)=>i),4))
  g.setAttribute('skinWeight',new T.Float32BufferAttribute(Array(8).fill([.5,.25,.2,.05]).flat(),4))
  g.setAttribute('strain',new T.Float32BufferAttribute(Array(8).fill(.04),1))
  g.setAttribute('knitMagnitude',new T.Float32BufferAttribute(Array(8).fill(.2),1))
  g.setAttribute('damage',new T.Float32BufferAttribute([.84,.84,.84,.84,0,0,0,0],1))
  g.setAttribute('contact',new T.Float32BufferAttribute(8,1))
  g.setIndex([0,1,2,4,5,6,1,3,2,5,7,6])
  g.addGroup(0,6,0);g.addGroup(6,6,1)
  g.computeVertexNormals()
  const shell={ref:g.attributes.position.array,baseVertex:Uint32Array.from({length:8},(_,i)=>i)}
  return {g,shell}
}

function texel(g,tex,face){
  const {data,width}=tex.image
  const uv=g.attributes.uv
  let u=0,v=0
  for(let j=0;j<3;j++){
    const id=g.index.getX(3*face+j)
    u+=uv.getX(id)/3;v+=uv.getY(id)/3
  }
  const p=4*(Math.floor(v*width)*width+Math.floor(u*width))
  return Array.from(data.slice(p,p+4))
}

test('stocking export splits slots and legs, keeps weights and bakes coverage once',()=>{
  const {g:source,shell}=sheet(),g=source.clone(),fabrics=garmentMaterials()
  const leg=createGarmentMaterial({shader:'hosiery',knitVersion:2,color:'#ffffff',opacity:.6,
    frostBodyCoverage:.8,thinningStretch:25,metalness:.25},{region:'leg',diagnostic:'strain'})
  const heel=createGarmentMaterial({shader:'hosiery',color:'#118822',opacity:.7},{region:'heel'})
  const u=garmentUniforms(leg)
  function pixel(key,rgba){
    u['g_'+key].value=new T.DataTexture(new Uint8Array(rgba),1,1)
    u['g_'+key+'Set'].value=true
  }
  pixel('colorMap',[30,120,240,255])
  pixel('opacityMap',[128,255,255,255])
  pixel('normalMap',[200,128,255,255])
  const [m,h]=fabrics.knit([leg,heel],g,{shell,resolution:256})
  assert.deepEqual(g.groups,source.groups)
  assert.equal(g.attributes.position.count,12)
  assert.deepEqual(Object.keys(g.attributes).sort(),['normal','position','skinIndex','skinWeight','tangent','uv'])
  for(let j=0;j<g.index.count;j++){
    const src=source.index.getX(j),dest=g.index.getX(j)
    for(const key of ['position','normal','skinIndex','skinWeight']){
      const attr=g.attributes[key],size=attr.itemSize
      assert.deepEqual(attr.array.slice(dest*size,(dest+1)*size),source.attributes[key].array.slice(src*size,(src+1)*size))
    }
  }
  assert.equal(m.map,h.map)
  assert.equal(m.map.colorSpace,T.SRGBColorSpace)
  assert.equal(m.map.flipY,false)
  assert.equal(m.opacity,1);assert.equal(m.color.getHex(),0xffffff)
  assert.ok(m.transparent&&!m.vertexColors)
  const alpha=Math.round(128*.6*knitCoverage(.8,0,25,.12,.08))
  assert.deepEqual(texel(g,m.map,0),[30,120,240,0])
  assert.deepEqual(texel(g,m.map,1),[30,120,240,alpha])
  assert.deepEqual(texel(g,m.map,3).slice(0,3),[17,136,34])
  assert.equal(m.metalnessMap,m.roughnessMap)
  assert.equal(texel(g,m.metalnessMap,1)[2],64)
  assert.ok(texel(g,m.normalMap,1)[0]>128)
  assert.equal(source.attributes.position.count,8)
  assert.equal(leg.opacity,.6)
  const released=new Set()
  for(const t of [m,h,m.map,m.normalMap,m.roughnessMap])t.addEventListener('dispose',()=>released.add(t))
  fabrics.dispose()
  assert.equal(released.size,5)
  leg.dispose();heel.dispose()
})

test('portable folds sample each leg separately and disappear under lift',{skip:skipWithoutAddon('stockings/contact.txt')},()=>{
  const {g,shell}=sheet(),fabrics=garmentMaterials()
  for(const name of ['strain','knitMagnitude','damage'])g.attributes[name].array.fill(0)
  const rest=new T.BufferAttribute(new Float32Array(8*3),3)
  for(let i=0;i<8;i++)rest.setXYZ(i,2,i<4?-90:90,45)
  g.setAttribute('ankleRest',rest)
  const mat=createGarmentMaterial({shader:'hosiery',knitVersion:2,weaveNormalStrength:0},{type:'stocking',region:'leg'})
  const u=garmentUniforms(mat)
  // A synthetic two-leg atlas gives the left and right ankles opposite slopes.
  const rgba=Uint8Array.from({length:32},(_,i)=>[128,128,255,255][i%4])
  rgba[0]=32;rgba[4]=224
  u.g_wrinkleMap.value=new T.DataTexture(rgba,1,8)
  u.g_wrinkleMapSet.value=true
  const bake=lift=>{
    const geo=g.clone()
    geo.setAttribute('lift',new T.BufferAttribute(new Float32Array(8).fill(lift),1))
    const [m]=fabrics.knit([mat,mat],geo,{shell,resolution:128})
    const result=[0,1].map(face=>texel(geo,m.normalMap,face))
    geo.dispose()
    return result
  }
  try{
    const [left,right]=bake(0)
    assert.ok(left[0]<80&&right[0]>175)
    const flat=bake(.02)
    assert.deepEqual(flat,[[128,128,255,255],[128,128,255,255]])
    u.g_wrinkleStrength.value=0
    assert.deepEqual(bake(0),flat)
  }finally{
    u.g_wrinkleMap.value.dispose()
    mat.dispose();g.dispose();fabrics.dispose()
  }
})

test('invalid rest surfaces and missing artwork identify the failed stocking',()=>{
  const {g,shell}=sheet(),fabrics=garmentMaterials()
  const src=createGarmentMaterial({shader:'hosiery'},{region:'leg'})
  const options={shell,name:'Blue tights',resolution:256}
  const item={regions:{leg:{material:{colorMap:'data:image/png;base64,AAAA'}}}}
  assert.throws(()=>fabrics.knit([src,src],g,{...options,item}),/Blue tights.*leg colorMap/)
  shell.ref[0]=NaN
  assert.throws(()=>fabrics.knit([src,src],g,options),/Blue tights.*rest triangle/)
  fabrics.dispose();src.dispose()
})

test('rotated artwork and packed roughness follow the original grain across seams',()=>{
  const {g,shell}=sheet(),fabrics=garmentMaterials()
  const src=createGarmentMaterial({shader:'silk',color:'#ffffff',rotation:90,mapScale:1,roughness:.8})
  const u=garmentUniforms(src)
  const map=new T.DataTexture(Uint8Array.of(40,10,30,255,180,70,90,255),2,1)
  u.g_colorMap.value=u.g_roughnessMap.value=map
  u.g_colorMapSet.value=u.g_roughnessMapSet.value=true
  const [m]=fabrics.knit([src,src],g,{shell,resolution:256})
  // After a quarter turn the lower triangle samples the right half of
  // the print. Its neighbor is in a different chart and samples the left.
  assert.deepEqual(texel(g,m.map,1).slice(0,3),[180,70,90])
  assert.deepEqual(texel(g,m.map,3).slice(0,3),[40,10,30])
  assert.equal(texel(g,m.roughnessMap,1)[1],144)
  assert.equal(texel(g,m.roughnessMap,3)[1],32)
  fabrics.dispose();map.dispose();src.dispose()
})

test('a committed opening survives a fitted export without mutating the editor shell',async()=>{
  const body=await rig(),state=project('asian'),item=addGarmentPreset(state,'tights')
  const frame=calculate(body,state),live=createFitted(body,item),fabrics=garmentMaterials()
  try{
    live.update(frame,item,0)
    const mesh=live.group.children[0],shell=mesh.knitShell
    const index=shell.part.findIndex((id,i)=>shell.keys[id]==='leg'&&shell.ref[i*3]>.1&&Math.abs(shell.ref[i*3+1]-.32)<.015)
    const center=new T.Vector3().fromArray(shell.ref,index*3)
    const marks=growDamage(shell,[],{center,index,region:'leg'})
    assert.equal(marks.length,1)
    item.damageBake={version:1,chart:1,generator:1,marks}
    live.update(frame,item,0)
    const g=mesh.geometry.clone(),original=mesh.geometry.index.array.slice()
    assert.ok(compactGarment(g))
    assert.ok(g.index.count<original.length)
    const count=g.index.count
    const materials=fabrics.knit(mesh.material,g,{shell,item,resolution:512})
    assert.equal(g.index.count,count)
    assert.equal(materials.length,shell.keys.length)
    assert.deepEqual(mesh.geometry.index.array,original)
    assert.equal(mesh.geometry.attributes.damage.array,shell.attrs.damage)
    const {uv,tangent}=g.attributes
    assert.ok(uv.array.every(v=>v>0&&v<1)&&tangent.array.every(Number.isFinite))
    for(let i=0;i<count;i+=3){
      const a=g.index.getX(i),b=g.index.getX(i+1),c=g.index.getX(i+2)
      const area=(uv.getX(b)-uv.getX(a))*(uv.getY(c)-uv.getY(a))-(uv.getX(c)-uv.getX(a))*(uv.getY(b)-uv.getY(a))
      assert.ok(area>0)
    }
    g.dispose()
  }finally{fabrics.dispose();live.dispose()}
})
