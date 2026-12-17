import test from 'node:test'
import assert from 'node:assert/strict'
import {HEAD,JOINTS} from '../../src/head/archive.js'
import {checkSmoothing,smoothingLayer,smoothingStroke,smoothZone} from '../../src/head/smoothing.js'
import {pinnedVertices} from '../../src/head/sculpt.js'

function fixture(){
  const mask=new Float32Array(HEAD),anchor=new Float32Array(HEAD*3),faces=[]
  const size=25,n=size*size,center=(n-1)/2
  for(let i=0;i<n;i++){
    const x=i%size,y=Math.floor(i/size)
    mask[i]=1
    anchor.set([.03+.001*x,1.544+.001*y,.1],3*i)
    if(x&&y)faces.push(i-size-1,i-size,i,i-1-size,i,i-1)
  }
  const fit=[1,0,0,0,0,1,0,0,0,0,1,0]
  const apply=smoothingLayer({fit,mask},anchor,faces)
  const delta=new Float64Array((HEAD+JOINTS)*3)
  const index=3*(JOINTS+center)+2
  delta[index]=.1
  return {apply,anchor,center,index,delta}
}

test('smoothing damps a bump on the neutral cheek without accumulating or moving pins or joints',()=>{
  const {apply,delta,index,center}=fixture(),pins=new Set()
  delta[0]=3
  assert.equal(apply(delta,{},pins),delta)
  const full=apply(delta,{cheeks:100},pins)
  assert.ok(full.every(Number.isFinite))
  assert.ok(Math.abs(full[index])<.01)
  assert.equal(full[0],3)
  const half=apply(delta,{cheeks:50},pins)
  assert.ok(half[index]>full[index]&&half[index]<delta[index])
  assert.deepEqual(apply(delta,{cheeks:100},pins),full)
  assert.equal(apply(delta,{cheeks:100},new Set([center]))[index],.1)
  assert.deepEqual(apply(delta,{chin:100,forehead:100},pins),delta)
  assert.equal(apply(delta,{cheeks:0},pins),delta)
  assert.equal(delta[index],.1)
})

test('shape previews carry the displayed field and release solves the exact final surface',()=>{
  const {apply,delta,index,center}=fixture(),pins=new Set(),field={}
  const layer={cheeks:100}
  const start=apply(delta,layer,pins,field)
  const moved=delta.slice()
  moved[index]+=.04
  const preview=apply(moved,layer,pins,field)
  assert.ok(Math.abs(preview[index]-start[index]-.04)<1e-9)
  assert.equal(apply(moved,layer,new Set([center]),field)[index],moved[index])
  const committed=apply(moved,layer,pins)
  assert.notDeepEqual(committed,preview)
  assert.deepEqual(committed,fixture().apply(moved,layer,pins))
  assert.deepEqual(apply(moved,layer,pins,field),preview)
  assert.deepEqual(apply(moved,layer,pins,{}),committed)
})

test('mirrored strokes have bounded falloff and do not build up during a drag',()=>{
  const {anchor,center}=fixture()
  const other=700
  anchor.set([-.042,1.556,.1],3*other)
  const head={canDetail:i=>i<=other,mirrorVertex:()=>other}
  const brush={mirror:true,radius:8,strength:40,mode:'Erase'}
  const stroke=smoothingStroke({anchor,head},{cheeks:100},brush)
  const paint=stroke(center)
  assert.equal(paint[other],-40)
  assert.equal(paint[center],-40)
  assert.ok(paint[center+4]<0&&paint[center+4]>-40)
  assert.equal(paint[center+9],undefined)
  assert.equal(stroke(center),undefined)
  const restore=smoothingStroke({anchor,head},{cheeks:100,paint},{...brush,mode:'Paint',mirror:false})
  const next=restore(center)
  assert.equal(next[center],undefined)
  assert.equal(next[other],-40)
  checkSmoothing({paint:next})
})

test('smoothing excludes the eyes, lip border, nose and neck',()=>{
  for(const xyz of [[.03,1.6,.11],[.02,1.54,.1],[0,1.57,.12],[.035,1.46,0]]){
    assert.equal(smoothZone(xyz,0),undefined)
  }
  assert.ok(smoothZone([0,1.505,.1],0).chin)
  assert.ok(smoothZone([0,1.66,.1],0).forehead)
})

test('marker pins respect vertex IDs, marker names and symmetry',()=>{
  const markers=[{id:'left',vertex:1,mirror:'right'},{id:'right',vertex:2,mirror:'left'}]
  assert.deepEqual(pinnedVertices(markers,{pins:['left']}),new Set([1,2]))
  assert.deepEqual(pinnedVertices(markers,{pins:['1'],symmetry:false}),new Set([1]))
})

test('face files reject invalid smoothing parameters or brush indices',()=>{
  checkSmoothing(undefined)
  checkSmoothing({chin:68,cheeks:100,paint:{0:-25}})
  for(const layer of [null,[],{nose:20},{chin:-1},{forehead:101},{paint:{1:Infinity}},{paint:{[HEAD]:10}},{paint:{'3.5':20}}]){
    assert.throws(()=>checkSmoothing(layer),/smoothing/)
  }
})
