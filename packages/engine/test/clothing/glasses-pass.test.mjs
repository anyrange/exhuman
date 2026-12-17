import assert from 'node:assert/strict'
import test from 'node:test'
import {BoxGeometry,Mesh,MeshPhysicalMaterial,Scene} from 'three'
import {finish,materialFor,regions} from '../../src/clothing/night/glasses.js'
import {glassesPass} from '../../src/clothing/night/glasses-pass.js'

function fixture(){
  const rim=materialFor('whole'),lens=materialFor('lenses')
  finish(rim,'whole')
  finish(lens,'lenses')
  lens.opacity=regions.lenses.material.opacity
  lens.transparent=true
  const other=new MeshPhysicalMaterial({transmission:.6})
  const scene=new Scene()
  scene.add(new Mesh(new BoxGeometry(),[rim,lens]),new Mesh(new BoxGeometry(),other))
  return {rim,lens,other,scene}
}

test('clear glasses skip both sources of transmission only in the live preview',()=>{
  const {rim,lens,other,scene}=fixture()
  const calls=[]
  const pass=glassesPass({render(){
    calls.push([rim.transmission,lens.transmission,lens.visible,other.transmission])
  }})
  pass.render(scene,null,true)
  pass.render(scene,null,false)
  lens.opacity=.4
  pass.render(scene,null,true)
  assert.deepEqual(calls,[[0,0,false,.6],[.095,1,true,.6],[0,0,true,.6]])
  assert.equal(lens.opacity,.4)
})

test('failed previews restore the saved optics and preserve explicitly hidden lenses',()=>{
  const {rim,lens,scene}=fixture()
  const pass=glassesPass({render(){throw Error('test abort')}})
  for(const visible of [true,false]){
    lens.visible=visible
    assert.throws(()=>pass.render(scene,null,true),/test abort/)
    assert.equal(lens.visible,visible)
    assert.equal(rim.transmission,.095)
    assert.equal(lens.transmission,1)
  }
})
