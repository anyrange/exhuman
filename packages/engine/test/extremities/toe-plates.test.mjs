// @needs-assets
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {resolveAsset} from '../../../setup/epic-paths.mjs'
import * as T from 'three'
import {readEpic} from '../../src/epic/archive.ts'
import {createNailMask} from '../../src/extremities/nails.ts'
import {digitControls,controlsFor} from '../../src/extremities/controls.ts'
import {createToePlates,syncToePlates,disposeToePlates} from '../../src/extremities/toe-plates.ts'

const bytes=readFileSync(resolveAsset('public/epic/form-v1.bin'))
const body=await readEpic({bytes})
body.nailMask=createNailMask(body)
body.engine='epic'
const rest=body.anchor,look={nailColor:'#e99cb2',nailTint:70,shade:'studio',clothing:false}
function subject(){
  const mesh=new T.Mesh()
  const features=new T.BufferAttribute(new Float32Array(body.nailMask.length*4),4)
  body.nailMask.forEach((p,i)=>features.setW(i,p))
  mesh.geometry.setAttribute('features',features)
  return mesh
}

test('plates stay rigidly attached under whole foot transformations and report exact minima',()=>{
  const mesh=subject(),features=mesh.geometry.attributes.features
  const before=features.array.slice(),p=createToePlates({body,mesh,rest,look,enabled:true})
  assert.notDeepEqual(features.array,before)
  assert.equal(p.group.children.length,10)
  const initial=p.group.children.map(t=>t.matrix.clone())
  const next=rest.slice()
  const Tm=new T.Matrix4().makeRotationFromEuler(new T.Euler(.7,.1,1.1)).setPosition(.32,-.12,.18)
  new T.BufferAttribute(next,3).applyMatrix4(Tm)
  const {minY,minYBySide}=p.update(next)
  let minimum=Infinity
  for(const [i,plate] of p.group.children.entries()){
    const {geometry:g}=plate
    const predicted=initial[i].premultiply(Tm)
    assert.ok(plate.matrix.elements.every((v,j)=>Math.abs(v-predicted.elements[j])<2e-5))
    assert.ok(Math.abs(plate.matrix.determinant()-1)<1e-10)
    assert.ok(g.attributes.normal.array.every(Number.isFinite))
    assert.ok(g.attributes.position.array.every(Number.isFinite))
    assert.equal(g.groups.length,2)
    const n=g.attributes.position
    for(let j=0;j<n.count;j++)minimum=Math.min(minimum,new T.Vector3().fromBufferAttribute(n,j).applyMatrix4(plate.matrix).y)
  }
  assert.equal(minimum,minY)
  assert.equal(minY,Math.min(minYBySide.left,minYBySide.right))
  p.dispose()
  assert.equal(mesh.children.length,0)
  assert.deepEqual(features.array,before)
})

test('every plate control changes real mesh data or finish on its selected side',()=>{
  const mesh=subject()
  function evaluate(digits){
    const p=createToePlates({body,mesh,rest,look,digits})
    return p.group.children.map(t=>({vertices:t.geometry.attributes.position.array,colors:t.geometry.attributes.color.array,
      normals:t.geometry.attributes.normal.array,gloss:t.material[0].clearcoat,rough:t.material[0].clearcoatRoughness}))
  }
  const base=evaluate({toePlates:100})
  const polished=evaluate({toePlates:100,left:{toePlateTint:65}})
  for(const control of digitControls.filter(c=>c.plate)){
    const digits={toePlates:100,left:{[control.id]:control.id==='toePlates'?0:control.max}}
    // RGB controls are optical inputs. With no local layer the global
    // polish should still be visible, independent of the stored color.
    const channel=/^toePlate(Red|Green|Blue)$|NailPaint$/.test(control.id)
    if(channel){
      assert.deepEqual(base,evaluate(digits))
      digits.left.toePlateTint=65
    }
    const check=evaluate(digits)
    assert.equal(controlsFor(digits,'left','shape'),null)
    assert.deepEqual(base.slice(-5),check.slice(-5),control.id)
    assert.notDeepEqual((channel?polished:base).slice(0,5),check.slice(0,-5),control.id)
  }
  disposeToePlates(mesh)
})

test('old projects stay unchanged, hosiery hides geometry, and pose-only edits reuse plates',()=>{
  const mesh=subject(),m={restPositions:rest,positions:rest}
  const sync=()=>syncToePlates({body,m,mesh,look})
  sync()
  assert.equal(mesh.children.length,0)
  m.digits={toePlates:100}
  sync()
  const group=mesh.children[0]
  assert.ok(group)
  m.digits.bigtoeMtp=15
  m.restPositions=rest.slice()
  sync()
  assert.equal(mesh.children[0],group)
  syncToePlates({body,m,mesh,look:{...look,clothing:true,stockings:44}})
  assert.equal(mesh.children.length,0)
  sync()
  assert.notEqual(mesh.children[0],group)
  m.digits={}
  sync()
  assert.equal(mesh.children.length,0)
})

test('polish edits reuse raised plates and match a fresh render with per-toe offsets',()=>{
  const mesh=subject(),digits={toePlates:100,left:{bigtoeNailPolish:-22}}
  const m={restPositions:rest,positions:rest,digits}
  syncToePlates({body,mesh,m,look})
  const plates=[...mesh.children[0].children]
  const initial=plates[0].geometry.attributes.color.array.slice()
  for(const next of [{...look,nailColor:'#2140ca',nailTint:88},
    {...look,skinSource:'creator',creatorSkin:{Skin:{ToenailTintColor:[.2,.8,.3,1],ToenailTintIntensity:.6,ToenailRoughness:.24,ToenailMetallic:.2}}}]){
    syncToePlates({body,mesh,m,look:next})
    const fresh=createToePlates({body,mesh:subject(),rest,digits,look:next})
    assert.notDeepEqual(plates[0].geometry.attributes.color.array,initial)
    for(const [i,plate] of plates.entries()){
      assert.equal(mesh.children[0].children[i],plate)
      const other=fresh.group.children[i]
      assert.deepEqual(plate.geometry.attributes.color.array,other.geometry.attributes.color.array)
      for(const key of ['roughness','clearcoat','clearcoatRoughness','metalness'])
        assert.equal(plate.material[0][key],other.material[0][key])
    }
    fresh.dispose()
  }
  disposeToePlates(mesh)
})
