import {addonPath} from '../../../setup/addon-path.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {unzlibSync} from 'fflate'
import * as T from 'three'
import {garmentMaterials} from '../../src/clothing/export.ts'
import {createGarmentMaterial} from '../../src/clothing/shader.ts'
import {damageRun} from '../../src/clothing/knit-damage.ts'
import {setTearPixels} from '../../src/clothing/tear-pattern.ts'
import {skipWithoutAddon} from '../support/assets.mjs'

function mark(hole=0,kind='opening'){
  const run=damageRun({id:hole+1,kind,region:'leg',side:'l',seed:17,
    width:.115,length:.185,progress:kind==='run'?.6:1,
    point:[.13,.35,0],normal:[0,0,1],tangent:[0,1,0],
    pattern:{hole,run:hole,stretch:1,dx:0,dy:0}})
  // A support corner shared by both triangles, plus corners in the wrong
  // material slot. The remaining panel is a disconnected sheet.
  run.vertices=new Set([5,8,9,10,11])
  return run
}

function bake(tearRuns,{pose=0,lift=0,legacyDamage}={}){
  const g=new T.BufferGeometry(),fabrics=garmentMaterials()
  const panel=[.05,.25,0,.21,.25,0,.05,.45,0,.21,.45,0]
  const ref=new Float32Array([...panel,...panel,...panel])
  const uv=[0,0,.16,0,0,.20,.16,.20]
  g.setAttribute('position',new T.BufferAttribute(ref.slice(),3))
  g.setAttribute('uv',new T.Float32BufferAttribute([...uv,...uv,...uv],2))
  g.setAttribute('lift',new T.BufferAttribute(new Float32Array(12).fill(lift),1))
  // Deliberately invalid as a render mask. This field also serves contact.
  g.setAttribute('damage',new T.BufferAttribute(new Float32Array(12).fill(1),1))
  g.setIndex([0,1,2,1,3,2,4,5,6,5,7,6,8,9,10,9,11,10])
  g.addGroup(0,12,0);g.addGroup(12,6,1)
  g.computeVertexNormals()
  g.translate(0,0,pose)
  const baseVertex=Uint32Array.of(4,5,6,7,0,1,2,3,8,9,10,11)
  const shell={ref,baseVertex,keys:['leg','heel'],tearRuns,legacyDamage}
  const src=createGarmentMaterial({shader:'hosiery',color:'#ffffff',opacity:.6,
    frostBodyCoverage:1,weaveTiling:80,weaveContrast:0,weaveNormalStrength:0},{type:'stocking',region:'leg'})
  try{
    const [m]=fabrics.knit([src,src],g,{shell,resolution:256})
    const {data,width}=m.map.image
    function center(index){
      const lo=g.index.getX(index),hi=g.index.getX(index+4)
      const {uv}=g.attributes
      const u=(uv.getX(lo)+uv.getX(hi))*.5,v=(uv.getY(lo)+uv.getY(hi))*.5
      return data[4*(Math.floor(v*width)*width+Math.floor(u*width))+3]
    }
    return {data,normal:m.normalMap.image.data,centers:[center(0),center(6),center(12)]}
  }finally{g.dispose();src.dispose();fabrics.dispose()}
}

test('portable tears bake cutouts, dark yarn and raised edges only on the supported rest panel',{skip:skipWithoutAddon('stockings/stocking-tears.bin')},t=>{
  const masks=addonPath('stockings/stocking-tears.bin')
  setTearPixels(unzlibSync(readFileSync(masks)))
  t.after(()=>setTearPixels(null))
  const run=mark(),rest=bake([run])
  assert.deepEqual(rest.centers,[0,153,153])
  assert.ok(rest.data.some((v,i)=>i%4===0&&v<245&&rest.data[i+3]>0))
  assert.ok(rest.normal.some((v,i)=>i%4<2&&v>130))
  assert.deepEqual(bake([run],{pose:.5}),rest)
  const lifted=bake([run],{lift:.025})
  assert.ok(lifted.data.some((v,i)=>i%4===0&&v>rest.data[i]))
  const legacyDamage=new Float32Array(12).fill(1,4,8)
  assert.deepEqual(bake([run],{legacyDamage}).centers,[0,0,153])
  assert.deepEqual(bake([{id:1}]).centers,[0,0,0])
})

test('retained runs thin the portable knit and overlapping openings bake in either order',{skip:skipWithoutAddon('stockings/stocking-tears.bin')},()=>{
  const partial=mark(0,'run'),a=mark(1),b=mark(2)
  const retained=bake([partial])
  assert.ok(retained.data.some((v,i)=>i%4===3&&v>0&&v<150))
  assert.ok(retained.centers[0]>0)
  assert.deepEqual(bake([partial,a,b]),bake([b,a,partial]))
})
