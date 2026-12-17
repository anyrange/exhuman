import {test} from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import {nailFilm,portableNailFilm} from '../../src/extremities/finger-nail-film.js'

// Two triangles share one vertex on the border between enamel and skin.
function fixture(thickness=.45){
  const geometry=new T.BufferGeometry()
  geometry.setAttribute('nailFold',new T.Uint8BufferAttribute([0,0,0,0,70,50,220,180,255,255],2,true))
  geometry.setIndex([0,1,2,2,3,4])
  geometry.addGroup(0,3,0)
  geometry.addGroup(3,3,1)
  geometry.setAttribute('color',new T.Float32BufferAttribute(new Float32Array(15).fill(.5),3))
  geometry.setAttribute('nailGap',new T.Float32BufferAttribute([
    0,.5,1,.9,
    4,0,.5,1.2,
    4,0,1,1.2,
    -4,1,1,1.2,
    4,0,1,1.2,
  ],4))
  const enamel=new T.MeshPhysicalMaterial({vertexColors:true,clearcoat:.8,roughness:.12,normalMap:new T.Texture()})
  const film=nailFilm({jointNames:[]},{side:'left'},thickness)
  const bed=new T.Color(.2,.4,.6),edge=new T.Color(.6,.4,.2)
  const paint=(tint,sheer)=>film.set(enamel,bed,edge,bed,bed,tint,sheer)
  paint(0,.5)
  return {geometry,enamel,paint}
}

test('GLB enamel preserves the supported bed and cuticle while tinting and transmitting at the edge',()=>{
  const {geometry,enamel}=fixture()
  const clone=geometry.clone()
  const portable=portableNailFilm(clone,enamel)
  const rgba=clone.attributes.color
  assert.equal(rgba.itemSize,4)
  assert.ok(!clone.hasAttribute('nailGap'))
  assert.ok(!clone.hasAttribute('nailFold'))
  assert.deepEqual(clone.groups,geometry.groups)
  assert.deepEqual(clone.index.array,geometry.index.array)
  for(const i of [0,2,3,4])assert.deepEqual(Array.from(rgba.array.slice(4*i,4*i+4)),[.5,.5,.5,1])
  assert.ok(Math.abs(rgba.getX(1)-.69)<1e-6)
  assert.equal(rgba.getY(1),.5)
  assert.ok(Math.abs(rgba.getZ(1)-.31)<1e-6)
  assert.ok(Math.abs(rgba.getW(1)-.76)<1e-6)
  assert.notEqual(portable,enamel)
  assert.equal(portable.normalMap,enamel.normalMap)
  assert.equal(portable.clearcoat,enamel.clearcoat)
  assert.equal(portable.roughness,enamel.roughness)
  assert.equal(portable.transparent,true)
  assert.equal(geometry.attributes.color.itemSize,3)
  assert.ok(geometry.attributes.color.array.every(v=>v===.5))
  assert.ok(geometry.hasAttribute('nailGap'))
  assert.ok(geometry.hasAttribute('nailFold'))
})

test('export uses current polish, thickness and edge extent without changing the live blend mode',()=>{
  const {geometry,enamel,paint}=fixture(.65)
  paint(1,1)
  const opaque=geometry.clone()
  assert.equal(portableNailFilm(opaque,enamel).transparent,false)
  assert.equal(opaque.attributes.color.getW(1),1)
  paint(.25,.8)
  const sheer=geometry.clone()
  assert.equal(portableNailFilm(sheer,enamel).transparent,true)
  assert.ok(Math.abs(sheer.attributes.color.getW(1)-(1-.48*.75*.8*Math.exp(-.22)))<1e-6)
  const short=geometry.clone()
  short.attributes.nailGap.setW(1,1)
  assert.equal(portableNailFilm(short,enamel).transparent,false)
  assert.equal(enamel.transparent,true)
})

test('clay omits the studio field and keeps its own material and colors',()=>{
  const {geometry}=fixture()
  const clay=new T.MeshStandardMaterial(),rgb=geometry.attributes.color
  assert.equal(portableNailFilm(geometry,clay),undefined)
  assert.equal(geometry.attributes.color,rgb)
  assert.ok(!geometry.hasAttribute('nailGap'))
  assert.ok(!geometry.hasAttribute('nailFold'))
})
