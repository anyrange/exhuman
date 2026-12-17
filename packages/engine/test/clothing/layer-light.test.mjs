import test from 'node:test'
import assert from 'node:assert/strict'
import {BufferAttribute,Mesh,MeshStandardMaterial,PlaneGeometry,Vector3} from 'three'
import {createLayerLight} from '../../src/clothing/layer-light.js'
import {previewDecoder} from '../../src/motion/preview-decode.js'

function panel(type,size,n,depth){
  const g=new PlaneGeometry(size,size,n,n)
  g.addGroup(0,g.index.count,0)
  g.setAttribute('occlusion',new BufferAttribute(new Float32Array(g.attributes.position.count).fill(.25),1))
  const mesh=new Mesh(g,[new MeshStandardMaterial()])
  return {type,mesh,shift:new Vector3(0,0,depth)}
}

function center(part){
  const a=part.mesh.geometry.attributes.layerContact
  return a.getY((a.count-1)/2)
}

test('layer shade follows the posed overlap and never darkens unrelated pieces',()=>{
  const shade=createLayerLight()
  const base=panel('plaidMini',.40,64,0),top=panel('knitCrew',.18,36,.008)
  const unrelated=panel('glasses',.1,8,.01)
  shade([base,top,unrelated])
  const g=base.mesh.geometry
  const a=g.attributes.layerContact,initial=a.version
  assert.ok(center(base)>.5)
  assert.equal(a.getY(0),0)
  assert.equal(a.getX(0),.25)
  assert.ok(g.attributes.occlusion.array.every(x=>x===.25))
  assert.ok(!top.mesh.geometry.attributes.layerContact)
  assert.ok(!unrelated.mesh.geometry.attributes.layerContact)
  shade([unrelated,top,base])
  assert.equal(a.version,initial,'a camera or reorder needs no new ambient field')
  top.mesh.material[0].opacity=.15
  shade([base,top])
  assert.ok(center(base)>0&&center(base)<.4)
  top.shift.z=.25
  shade([base,top])
  assert.equal(center(base),0)
  top.shift.z=.01
  shade([base,top])
  assert.ok(center(base)>0)
  top.mesh.visible=false
  shade([base,top])
  assert.equal(center(base),0)
  g.attributes.occlusion.array.fill(.5)
  g.attributes.occlusion.needsUpdate=true
  shade([base,top])
  assert.equal(a.getX(0),.5)
})

test('tessellation, motion, removal and return to a cached fit keep contact local',()=>{
  const shade=createLayerLight()
  const shell=panel('stocking',.40,56,0)
  const fine=panel('slipDress',.20,56,.016),coarse=panel('slipDress',.20,16,.016)
  shade([shell,fine])
  const near=center(shell)
  shade([shell,coarse])
  assert.ok(Math.abs(center(shell)-near)<.01)
  coarse.mesh.geometry.translate(.4,0,0)
  shade([shell,coarse])
  assert.equal(center(shell),0)
  shade([shell,fine])
  assert.equal(center(shell),near)
  shade([shell])
  assert.equal(center(shell),0)
  assert.ok(shell.mesh.material[0].defines.CLOTH_LAYER_CONTACT)
  assert.equal(shell.mesh.geometry.attributes.occlusion.itemSize,1)
})

test('the decoder blends layer contact across motion keys and respects live edits',()=>{
  const parts=[panel('plaidMini',.4,38,0),panel('knitCrew',.18,20,0)]
  const [base,top]=parts
  const items=parts.map(({type},id)=>({id,type,regions:{whole:{material:{opacity:1}}}}))
  const meshes=parts.map(({mesh:{geometry:g}},id)=>({
    id,regions:['whole'],index:g.index.array,groups:g.groups,
    count:g.attributes.position.count,attributes:{occlusion:g.attributes.occlusion}
  }))
  const body={anchor:Float32Array.of(0,0,0,1,0,0,0,1,0),triangles:Uint32Array.of(0,1,2)}
  function key(z){
    const empty=new Float32Array(0)
    const cloth=parts.map(({mesh})=>mesh.geometry.attributes.position.array.slice())
    for(let i=2;i<cloth[1].length;i+=3)cloth[1][i]=z
    return {id:0,positions:[body.anchor,empty,empty,empty,empty,empty,...cloth],
      strain:[null,null],joints:empty,rotations:empty,raw:empty,loads:[]}
  }
  const a=key(.006),b=key(.23),layouts=[{meshes}]
  const decode=previewDecoder(body,[a,b],layouts,2,undefined,0,items)
  const draw=createLayerLight()
  const first=decode({index:0})
  assert.equal(first.layerShadow.length,meshes[0].count)
  assert.equal(first.layerShadow.buffer,first.buffer)
  assert.equal(first.layerShadow.byteOffset+first.layerShadow.byteLength,first.buffer.byteLength)
  const middle=(meshes[0].count-1)/2,initial=first.layerShadow[middle]
  assert.ok(initial>120)
  const next=decode({index:1,buffer:first.buffer})
  assert.equal(next.buffer,first.buffer)
  assert.equal(next.layerShadow[middle],Math.round(initial/2))
  top.mesh.geometry.attributes.position.array.set(next.positions[7])
  top.mesh.geometry.attributes.position.needsUpdate=true
  draw(parts,next)
  assert.ok(Math.abs(center(base)-next.layerShadow[middle]/255)<1e-6)
  top.mesh.material[0].opacity=0
  draw(parts,next)
  assert.equal(center(base),0,'a hidden layer cannot cast a cached shadow')
  top.mesh.material[0].opacity=1
  draw(parts,next)
  assert.ok(center(base)>.2)
  assert.equal(decode({index:2}).layerShadow[middle],0)
  assert.equal(decode({index:3}).layerShadow[middle],next.layerShadow[middle])
  assert.equal(decode({index:1,boundary:a}).layerShadow[middle],initial,'section boundary')
  assert.equal(previewDecoder(body,[a,b],layouts,2)({index:0}).layerShadow,undefined)
  assert.equal(a.layerShadow,undefined,'derived lighting is never written to a saved pose')
})
