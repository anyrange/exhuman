import assert from 'node:assert/strict'
import test from 'node:test'
import {Color,Group} from 'three'
import {BEARD_STYLE_NAMES,BEARD_STYLES,beardOf} from '@exhuman/contracts'
import {beardRows,beardStrands,createBeardShadow} from '../../src/portrait/beard.ts'

// Synthetic patch on the side of the jaw, with a second triangle on the forehead.
const anchor=Float32Array.of(.04,1.52,.065, .06,1.52,.065, .04,1.54,.065, 0,1.66,.1, .02,1.66,.1, 0,1.68,.1)
const data={anchor,triangles:[0,1,2,3,4,5]}
const hairColor=new Color('#3b271b')
const setup=()=>{
  const group=new Group(),draw=beardStrands(data,group)
  const [mesh]=group.children
  return {mesh,update:(look,face=anchor)=>draw(face,{hairColor,...look}),positions:()=>mesh.geometry.attributes.position.array.slice()}
}
const hairs=mesh=>mesh.geometry.attributes.position.count/(2*beardRows)

test('a style gives every value, and the mustache is cut with the beard until it is set',()=>{
  assert.equal(beardOf({}),null)
  assert.equal(beardOf({beard:'nonsense'}),null)
  for(const style of BEARD_STYLE_NAMES){
    const beard=beardOf({beard:style})
    assert.equal(beard.length,BEARD_STYLES[style].length)
    assert.equal(beard.mustacheLength,BEARD_STYLES[style].mustacheLength)
  }
  assert.equal(beardOf({beard:'full',beardLength:10}).mustacheLength,4.5)
  assert.equal(beardOf({beard:'full',beardLength:10,beardMustacheLength:12}).mustacheLength,12)
})

test('hairs grow on the jaw only, the same every time, and are gone with the beard',()=>{
  const one=setup(),two=setup()
  one.update({})
  assert.equal(one.mesh.visible,false)
  one.update({beard:'full'})
  two.update({beard:'full'})
  assert.equal(one.mesh.visible,true)
  assert.ok(hairs(one.mesh)>50)
  assert.deepEqual(one.positions(),two.positions())
  for(let i=1;i<one.positions().length;i+=3)assert.ok(one.positions()[i]<1.6)
  one.update({beard:'mustache'})
  assert.equal(one.mesh.visible,false)
  one.update({beard:'full',beardJaw:0,beardCheeks:0,beardChin:0,beardNeck:0})
  assert.equal(one.mesh.visible,false)
  one.update({})
  assert.equal(one.mesh.visible,false)
})

test('density thins the hairs, length grows them and colour leaves the shape',()=>{
  const {mesh,update,positions}=setup()
  update({beard:'full'})
  const full=hairs(mesh),shape=positions()
  const reach=()=>{
    const p=mesh.geometry.attributes.position.array,last=6*(beardRows-1)
    let sum=0
    for(let i=0;i<p.length;i+=6*beardRows)sum+=Math.hypot(p[i]-p[i+last],p[i+1]-p[i+last+1],p[i+2]-p[i+last+2])
    return sum/hairs(mesh)
  }
  const before=reach(),brown=mesh.geometry.attributes.color.array.slice()
  update({beard:'full',beardColor:'#c8a060'})
  assert.deepEqual(positions(),shape)
  assert.ok(mesh.geometry.attributes.color.array[0]>brown[0])
  update({beard:'full',beardLength:40})
  assert.ok(reach()>1.4*before)
  update({beard:'full',beardDensity:30})
  assert.ok(hairs(mesh)<.7*full)
})

test('hairs follow the skin rigidly and stay outside it',()=>{
  const {update,positions}=setup()
  update({beard:'short'})
  const before=positions()
  update({beard:'short'},anchor.map((x,i)=>i%3===1?x-.01:x))
  const after=positions()
  for(let i=0;i<before.length;i++)assert.ok(Math.abs(after[i]-before[i]+(i%3===1?.01:0))<1e-6)
  for(let i=2;i<before.length;i+=3)assert.ok(before[i]>.065-2e-4)
})

test('the skin darkens under a beard and stays untouched without one',()=>{
  const shadow=createBeardShadow(anchor),skin={r:.6,g:.4,b:.3}
  const tint=look=>{
    const out=new Float32Array(anchor.length).fill(1)
    shadow.apply(out,{skin,hairColor,...look})
    return out
  }
  assert.equal(shadow.key({hairColor}),'')
  assert.deepEqual([...tint({})],Array(18).fill(1))
  const dark=tint({beard:'full'})
  assert.ok(dark[0]<.8)
  assert.deepEqual([...dark.subarray(9)],Array(9).fill(1))
})
