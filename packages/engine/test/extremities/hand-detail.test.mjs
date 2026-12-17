import test from 'node:test'
import assert from 'node:assert/strict'
import {BufferAttribute,Color} from 'three'
import {checkedHandDetail,createHandDetail,sourceHandDetail} from '../../src/extremities/hand-detail.js'
import {handFrame,handSamples} from '../../src/extremities/hand-landmarks.js'
import {handTone} from '../../src/extremities/hand-color.js'
import {localNormals} from '../../src/extremities/local-normals.js'
import {normals} from '../../src/math/mesh.js'
import {fingers} from '../../src/extremities/controls.js'

// Two straight, synthetic hands. The fixture uses centimetres for the
// rest joints and metres for the independent skin and normal buffers.
function mock(){
  const jointNames=[],jointRotation=[],jointBase=[],jointIds=[],anchor=[],offsets=[0],weights=[],nailMask=[]
  const triangles=[],normal=[],ids={}
  for(const sign of [1,-1]){
    const side=sign>0?'left':'right',tag=sign>0?'_l':'_r'
    const bone=(name,x,z)=>{
      jointNames.push(name+tag)
      jointBase.push(sign*x/10,140,z/10)
      jointRotation.push(...(sign===1?[0,0,0,1]:[1,0,0,0]))
    }
    const vertex=(key,x,z,y,id='hand',nail=0)=>{
      ids[side][key]=anchor.length/3
      anchor.push(sign*.001*x,1.4-.001*y,.001*z)
      normal.push(0,-1,0)
      jointIds.push(jointNames.indexOf(id+tag))
      weights.push(1)
      offsets.push(weights.length)
      nailMask.push(nail)
    }
    ids[side]={}
    bone('hand',500,0)
    for(const [i,id] of fingers.entries()){
      for(const [j,x] of [575,609,636].entries())bone(id+'_0'+(j+1),x,-50+20*i)
    }
    vertex('forearm',302,0,10)
    vertex('tendon',547,-7,12)
    vertex('knuckle',575,-10,12)
    vertex('crest',576,-31.6,13)
    vertex('dorsalWeb',591,0,14)
    vertex('innerWeb',591,0,4.5)
    vertex('underside',575,-10,-12)
    vertex('shaft',592,-10,7,'middle_01')
    vertex('pip',609,-10,8,'middle_02')
    vertex('mid',623,-10,7,'middle_02')
    vertex('distal',631,-10,7,'middle_02')
    vertex('dip',636,-10,7,'middle_03')
    vertex('fold',643,-10,7,'middle_03')
    vertex('nail',648,-10,7,'middle_03',1)
    const thumb=jointNames.indexOf('thumb_02'+tag)*3
    jointBase.splice(thumb,3,sign*55,143.2,-4.4)
    vertex('pulp',654,-50,-5,'thumb_03')
    vertex('thumbHood',626,-49.3,5,'thumb_02')
    vertex('thumbSide',626,-42,-5,'thumb_02')
    vertex('thumbNail',654,-50,5,'thumb_03',1)
    vertex('thumbWall',568,-46,-32,'thumb_02')
    vertex('indexWall',578.5,-39,-4,'index_01')
    vertex('web',560,-36,-23.5)
    vertex('rim',568,-42,-8)
    const v=ids[side]
    triangles.push(v.dip,v.fold,v.nail)
  }
  const attrs=Object.fromEntries(['footField','footVein','footRelief','footStyle'].map(k=>[
    k,new BufferAttribute(new Float32Array(weights.length*4),4)]))
  const body={anchor:Float32Array.from(anchor),jointIds,jointNames,jointRotation,jointBase,offsets,weights,nailMask,triangles}
  return {body,ids,normal,attrs,mesh:{geometry:{attributes:attrs}}}
}

test('mirrored charts have the same anatomical directions and no fold between hinges',()=>{
  const {body,ids}=mock()
  for(const side of ['left','right']){
    const f=handFrame(body,side),points=handSamples(body,side)
    const value=name=>points.find(p=>p.i===ids[side][name])
    assert.equal(handSamples(body,side),points)
    assert.deepEqual(f.chart(f.wrist),[0,0,0])
    assert.ok(Math.abs(f.ray[1].x+30)<1e-6)
    assert.ok(Math.abs(f.ray[4].x-30)<1e-6)
    assert.equal(value('forearm'),undefined)
    assert.ok(value('tendon').tendon>.6)
    assert.ok(value('knuckle').contour>.6)
    assert.equal(value('underside').contour,0)
    assert.ok(value('pip').pip>value('shaft').pip)
    assert.ok(value('pip').ridge>.9&&value('distal').distal>.95)
    assert.ok(value('mid').line>10)
    assert.ok(value('mid').crease<.01)
    assert.equal(value('fold').fold,1)
    assert.equal(value('mid').fold,0)
  }
})

test('a pale knuckle and a translucent finger web never push the deep walls together',()=>{
  const {body,mesh,attrs,ids,normal}=mock()
  const common={knuckle:150,cushion:0,tendon:0,ridge:0,distalRidge:0}
  const settings={left:{...common,blanch:130,webScatter:115},right:{...common,blanch:0,webScatter:0}}
  const hands=createHandDetail({body,mesh,settings})
  const p=body.anchor.slice()
  hands.update({positions:p,normal})
  const {footField:color,footRelief:relief}=attrs
  const shift=i=>1000*(body.anchor[i*3+1]-p[i*3+1])
  for(const {innerWeb,dorsalWeb} of Object.values(ids)){
    assert.ok(shift(dorsalWeb)>1)
    assert.ok(shift(innerWeb)<.35*shift(dorsalWeb))
  }
  for(const key of ['crest','innerWeb','dorsalWeb']){
    assert.ok(Math.abs(shift(ids.left[key])-shift(ids.right[key]))<.001)
  }
  assert.ok(color.getX(ids.left.crest)<color.getX(ids.right.crest)-1)
  assert.ok(color.getX(ids.left.innerWeb)>color.getX(ids.right.innerWeb)+.4)
  assert.ok(relief.getZ(ids.left.innerWeb)>relief.getZ(ids.right.innerWeb)+.2)
  hands.dispose()
})

test('dorsal flush and vein sweep stay off the palm, nail bed and finger joints',()=>{
  const {body,mesh,attrs,ids}=mock()
  const settings={left:{backWarmth:100,veinSweep:75},right:{}}
  const hands=createHandDetail({body,mesh,settings})
  const {footField:color,footVein:vein}=attrs
  const {left:l,right:r}=ids
  assert.ok(color.getX(l.tendon)-color.getX(r.tendon)>.24)
  assert.ok(vein.getX(l.tendon)<vein.getX(r.tendon)-6)
  for(const name of ['knuckle','underside','pip','mid','fold']){
    assert.equal(color.getX(l[name]),color.getX(r[name]))
    if(name!=='underside')assert.ok(Math.abs(vein.getX(l[name])-vein.getX(r[name]))<.01)
  }
  hands.dispose()
})

test('thumb pad contrast follows the IP joint without moving skin or coloring either nail',()=>{
  const {body,mesh,attrs,ids,normal}=mock()
  const {left:l,right:r}=ids
  const active=createHandDetail({body,mesh,settings:{left:{thumbContrast:100},right:{}}})
  const {footField:color,footRelief:relief,footStyle:style}=attrs
  const positions=body.anchor.slice()
  active.update({positions,normal})
  assert.ok(style.getW(l.thumbHood)<-.9)
  assert.ok(style.getW(r.thumbHood)>=0)
  assert.ok(relief.getZ(l.thumbHood)<relief.getZ(r.thumbHood))
  assert.ok(relief.getZ(l.thumbSide)>relief.getZ(r.thumbSide))
  assert.ok(color.getX(l.thumbSide)>color.getX(r.thumbSide))
  for(const key of ['thumbNail','nail','pip','tendon']){
    assert.equal(color.getX(l[key]),color.getX(r[key]))
    assert.equal(relief.getZ(l[key]),relief.getZ(r[key]))
  }
  active.dispose()
  const reset=createHandDetail({body,mesh,settings:{left:{},right:{}}})
  const neutral=body.anchor.slice()
  reset.update({positions:neutral,normal})
  assert.deepEqual(positions,neutral)
  assert.ok(style.getW(l.thumbHood)>=0)
  reset.dispose()
})

test('surface settings apply only to the chosen hand and release just its attribute slots',()=>{
  const {body,mesh,attrs,ids,normal}=mock()
  const source=body.anchor.slice(),l=ids.left
  for(const attr of Object.values(attrs))attr.setXYZW(l.forearm,2,3,4,5)
  const make=side=>createHandDetail({body,mesh,settings:{[side]:{ridge:100,distalRidge:80}}})
  const left=make('left')
  assert.ok(left.displaced)
  assert.ok(attrs.footField.getX(l.pip)>attrs.footField.getX(l.mid))
  assert.ok(attrs.footVein.getW(l.pip)<0)
  assert.ok(attrs.footVein.getW(l.tendon)>0)
  assert.equal(attrs.footField.getX(ids.right.pip),0)
  const positions=source.slice()
  left.update({positions,normal})
  for(const k of ['pip','knuckle','tendon','distal'])assert.ok(positions[l[k]*3+1]<source[l[k]*3+1])
  for(const i of [l.forearm,l.underside,l.nail,...Object.values(ids.right)]){
    assert.deepEqual(positions.slice(i*3,i*3+3),source.slice(i*3,i*3+3))
  }
  assert.deepEqual(body.anchor,source)
  const right=make('right')
  left.dispose()
  assert.ok(attrs.footField.getX(ids.right.pip)>0)
  assert.equal(attrs.footField.getX(l.pip),0)
  right.dispose()
  for(const attr of Object.values(attrs)){
    assert.deepEqual([...attr.array.slice(0,4)],[2,3,4,5])
    assert.ok(attr.array.slice(4).every(x=>x===0))
  }
})

test('normalization ignores unknown settings, bounds values and never enables an absent hand',()=>{
  assert.deepEqual(checkedHandDetail({left:null,right:[]}),{})
  const input={left:{ridge:450,distalRidge:-90,cool:NaN,lights:100}}
  const out=checkedHandDetail(input)
  assert.deepEqual(out,{left:{...sourceHandDetail.left,ridge:150,distalRidge:-50}})
  assert.equal(input.left.ridge,450)
  const {body,mesh}=mock()
  const skin=createHandDetail({body,mesh,settings:{left:{tendon:0,knuckle:0,pipWarmth:75}}})
  assert.equal(skin.displaced,false)
  assert.ok(mesh.geometry.attributes.footField.array.some(v=>v>0))
})

test('hand and cuticle tones share linear-light exposure, undertone and local warmth',()=>{
  const source=new Color(.46,.32,.26)
  assert.deepEqual(handTone(source.clone(),null,0),source)
  assert.deepEqual(handTone(source.clone(),{lightness:-100},0),source.clone().multiplyScalar(.5))
  const flush=handTone(source.clone(),{},1)
  assert.ok(flush.r>source.r&&flush.b<source.b&&flush.g<source.g)
  const cool=handTone(source.clone(),{cool:75},0)
  assert.ok(cool.r<source.r&&cool.b>source.b)
})

test('a raised plate exposes living skin on its old painted mask without moving that bed',()=>{
  const {body,mesh,normal,attrs,ids}=mock()
  const settings={left:{tipWarmth:75,thumbWarmth:84},right:{tipWarmth:75,thumbWarmth:84}}
  const hands=createHandDetail({body,mesh,settings,digits:{fingerPlates:100,right:{fingerPlates:0}}})
  const p=body.anchor.slice()
  hands.update({positions:p,normal})
  for(const name of ['nail','thumbNail']){
    const i=ids.left[name]
    assert.ok(attrs.footField.getX(i)>.2)
    assert.equal(attrs.footField.getX(ids.right[name]),0)
    assert.deepEqual(p.slice(3*i,3*i+3),body.anchor.slice(3*i,3*i+3))
  }
  hands.dispose()
})

test('thumb-pad tone changes neither the index web nor the other fingertips',()=>{
  const {body,mesh,ids,attrs}=mock()
  const settings={left:{thumbWarmth:97,thumbLight:76},right:{thumbWarmth:0,thumbLight:0}}
  const hands=createHandDetail({body,mesh,settings})
  for(const [field,c] of [[attrs.footField,'getX'],[attrs.footRelief,'getZ']]){
    assert.ok(field[c](ids.left.pulp)>field[c](ids.right.pulp)+.20)
    for(const name of ['web','rim','pip','nail','fold']){
      const diff=field[c](ids.left[name])-field[c](ids.right[name])
      assert.ok(Math.abs(diff)<.001,name)
    }
  }
  hands.dispose()
})

test('a closing thumb deepens the web, reopening removes the flush without accumulating pigment',()=>{
  const {body,mesh,attrs,ids}=mock()
  const {thumbWall,indexWall,web,rim,pip}=ids.left
  const settings={left:{webFlush:100,knuckle:0,tendon:0}}
  const hands=createHandDetail({body,mesh,settings})
  assert.equal(hands.displaced,false)
  const baseline=attrs.footField.getX(pip)
  function move(scale){
    const positions=body.anchor.slice()
    for(let j=0;j<3;j++){
      const a=3*thumbWall+j,b=3*indexWall+j
      positions[a]=positions[b]+(positions[a]-positions[b])*scale
    }
    const copy=positions.slice()
    hands.update({positions})
    assert.deepEqual(positions,copy)
    assert.equal(attrs.footField.getX(pip),baseline)
    assert.equal(attrs.footField.getX(ids.right.web),0)
    return [attrs.footField.getX(web),attrs.footField.getX(rim),attrs.footRelief.getZ(web)]
  }
  const open=move(1.4),shut=move(.65)
  assert.ok(shut[0]>open[0]+2&&shut[1]>open[1]+1.5)
  assert.ok(shut[2]<open[2]-.5)
  const mid=move(.9)
  assert.ok(mid[0]>open[0]&&mid[0]<shut[0])
  assert.deepEqual(move(.65),shut)
  assert.deepEqual(move(1.4),open)
  hands.dispose()
})

test('the compact normal pass includes boundary faces and leaves unrelated authored normals alone',()=>{
  const mesh=new Float32Array([
    0,0,0, 1,0,0, 0,1,0, 1,1,.8, 2,0,.2, 2,1,-.1, 3,0,0, 3,1,0
  ])
  const triangles=[0,1,2, 2,1,3, 3,1,4, 3,4,5, 5,4,6, 5,6,7]
  const shade=localNormals(8,triangles,[[{i:0}]])
  const input=normals(mesh,triangles)
  input.set([.5,.3,.4],9)
  const source=input.slice(),result=new Float32Array(input.length)
  mesh[2]=.67
  const expected=normals(mesh,triangles)
  expected.set(input.subarray(9),9)
  shade(mesh,input,result)
  assert.deepEqual(result,expected)
  assert.deepEqual(input,source)
  shade(mesh,input,input)
  assert.deepEqual(input,expected)
})
