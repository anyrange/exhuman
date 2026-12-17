import test from 'node:test'
import assert from 'node:assert/strict'
import {HEAD,JOINTS} from '../../src/head/archive.js'
import {precisionLayer,maxPoints} from '../../src/head/precision.js'
import {newPoints} from '../../src/precision/features.js'

function fixture(){
  const mask=new Float32Array(HEAD),anchor=new Float32Array(HEAD*3)
  for(let i=0;i<256;i++){
    mask[i]=1
    anchor[3*i]=(i%16)*.004
    anchor[3*i+1]=Math.floor(i/16)*.004
  }
  const fit=[1,0,0,0,0,1,0,0,0,0,1,0]
  const apply=precisionLayer({fit,mask},anchor)
  const delta=new Float64Array((HEAD+JOINTS)*3)
  const head={precisionOffset:apply.offset,mirrorVertex:i=>i^15}
  return {apply,delta,head}
}

test('adding mirrored handles inherits the asymmetric sculpt, including at partial strength',()=>{
  const {apply,delta,head}=fixture()
  const layer={version:1,strength:.6,points:{0:[1,0,2,14],15:[-2,1,-1,12]}}
  const before=apply(delta,layer)
  const added=newPoints(head,layer,1,true)
  assert.ok(added[1][2]>0&&added[14][2]<0)
  Object.assign(layer.points,added)
  const after=apply(delta,layer)
  assert.ok(after.every((v,i)=>Math.abs(v-before[i])<1e-10))
  assert.deepEqual(newPoints(head,layer,1,true),{})
  layer.points[1]=[0,0,0,22]
  assert.ok(Math.abs(apply(delta,layer)[(JOINTS+1)*3+2])<1e-10)
})

test('dense precision edits honor the last handle, value changes, radius changes and removals',()=>{
  const {apply,delta}=fixture()
  assert.equal(maxPoints,256)
  const layer={version:1,points:{}}
  for(let i=0;i<256;i++)layer.points[i]=[0,i%5-2,i%7-3,12+i%3]
  function check(){
    const result=apply(delta,layer)
    for(const [id,pt] of Object.entries(layer.points)){
      for(let j=0;j<3;j++)assert.ok(Math.abs(result[(JOINTS+Number(id))*3+j]-.1*pt[j])<1e-9)
    }
  }
  check()
  layer.points[255][2]=5
  check()
  layer.points[252][3]=21
  check()
  delete layer.points[15]
  check()
})
