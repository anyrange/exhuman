import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {resolveAsset} from '../../setup/epic-paths.mjs'
import {Vector3,ShaderLib,BufferGeometry,BufferAttribute} from 'three'
import {contactSurface} from '../src/studio/contact-surface.ts'
import {createPatch,reconstruct} from '../src/dynamics/refine.ts'
import {eyePreview} from '../src/portrait/eye-preview.ts'
import {eyeMotion} from '../src/portrait/eye-motion.ts'
import {normals,expand} from '../src/math/mesh.ts'
import {irisEditor} from '../src/portrait/iris.ts'
import {cornea} from '../src/portrait/cornea.ts'
import {readEpic} from '../src/epic/archive.ts'
import {loadHead} from '../src/head/index.ts'

const read=name=>readFileSync(resolveAsset('public/'+name))
const data=await readEpic({bytes:read('epic/form-v1.bin')})
const head=await loadHead(data,{bytes:read('head/model-v1.bin')})
const fit=expression=>head.apply({positions:data.anchor},{preset:'lena',expression}).head

test('paired eyes have distinct repeatable fibres and dilation leaves the sclera intact',()=>{
  const a=irisEditor(1),b=irisEditor(-1)
  try{
    const radius=a.update({})
    assert.equal(b.update({}),radius)
    const {width,data}=a.map.image
    const original=data.slice(),version=a.map.version
    assert.ok(data.some((x,i)=>x!==b.map.image.data[i]))
    a.update({eyeWetness:0,eyeIrisDepth:100})
    assert.equal(a.map.version,version)
    assert.equal(a.update({eyePupil:100}),radius)
    const row=4*width*Math.floor(width*.45)
    assert.deepEqual(data.slice(row,row+width*.85),original.slice(row,row+width*.85))
    const at=row+4*Math.floor(width*.605)
    assert.ok(data[at]<original[at])
    a.update({eyeVesselReach:0})
    const short=data.slice()
    a.update({eyeVesselReach:100})
    assert.ok(data.some((x,i)=>x<short[i]&&i%4===1))
    a.update({eyeVeins:0})
    assert.ok(data.some((x,i)=>x>original[i]&&i%4===1))
    a.update({})
    assert.deepEqual(data,original)
  }finally{a.map.dispose();b.map.dispose()}
})

test('the eyelid samples close on blink and the refracting frame rotates with gaze',()=>{
  for(const side of [-1,1]){
    const origin=new Vector3(side*.032,1.60983,.0948)
    const {material,update}=cornea(data,side,origin)
    try{
      const shader={...ShaderLib.standard,uniforms:{}}
      material.onBeforeCompile(shader)
      const {eyeAxis,eyeLids,eyeOffset,eyeWet,eyeDepth}=shader.uniforms
      const gap=()=>eyeLids.value[32]-eyeLids.value[33]
      update({},fit({}))
      const front=eyeAxis.value.clone()
      assert.ok(gap()>4)
      update({},fit({lookX:.9}))
      assert.ok(Math.abs(eyeAxis.value.elements[6]-front.elements[6])>.12)
      assert.ok(Math.abs(eyeAxis.value.determinant()-1)<1e-5)
      update({},fit({blink:1}))
      assert.ok(gap()<.5)
      update({eyeWetness:0,eyeIrisDepth:81})
      assert.deepEqual(eyeOffset.value,origin)
      assert.equal(eyeWet.value,0)
      assert.equal(eyeDepth.value,.81)
      assert.ok(eyeLids.value.every(Number.isFinite))
    }finally{material.map.dispose();material.dispose()}
  }
})

test('globe and gaze pivot translate as a unit on either side',()=>{
  for(const [side,eye,other,sign] of [['left','eyeLeft','eyeRight',1],['right','eyeRight','eyeLeft',-1]]){
    const anatomy={[side]:{globeOut:100,globeUp:100,globeDepth:100}}
    for(const expression of [{},{lookX:.72,lookY:.4},{blink:1}]){
      const a=fit(expression)
      const b=head.apply({positions:data.anchor},{preset:'lena',anatomy,expression}).head
      assert.deepEqual(b[other],a[other])
      const move=[1.65*sign,1.45,1.8]
      assert.ok(b[eye].every((x,j)=>Math.abs(1000*(x-a[eye][j])-move[j%3])<.002))
    }
    const a=head.neutral({preset:'lena'})
    const b=head.neutral({preset:'lena',anatomy})
    const pivot=3*(sign===1?328:331)
    for(let i=0;i<3;i++)assert.ok(Math.abs((a.joints[pivot+i]-b.joints[pivot+i])-(a[eye][i]-b[eye][i]))<.00003)
  }
})

test('raising the fold preserves the upper lash line',()=>{
  const lifted=head.apply({positions:data.anchor},{preset:'lena',anatomy:{left:{lidFoldHeight:100}}}).head
  const base=fit({})
  const difference=i=>1000*(lifted.anchor[3*i+1]-base.anchor[3*i+1])
  assert.ok(difference(4509)>2)
  assert.ok(Math.abs(difference(3988))<.001)
})

test('socket shading responds to movement and does not accumulate over repeated poses',async()=>{
  const {periocular}=await import('../src/portrait/periocular.ts')
  const finish={tint:new Float32Array(data.anchor.length).fill(1)}
  const socket=periocular(data,finish)
  const open=fit({})
  assert.equal(socket.update(open,true),true)
  const before=socket.tint.slice()
  assert.equal(socket.update(open,false),false)
  socket.update(fit({lidRaise:.65,cheekRaise:.4}),false)
  assert.ok(socket.tint.every(v=>v>0&&v<=1))
  assert.ok(socket.tint.some((v,i)=>Math.abs(v-before[i])>.02))
  socket.update(open,false)
  assert.deepEqual(socket.tint,before)
})

test('idle glances settle, spontaneous blinks release, and pointer tracking returns to idle',async()=>{
  const step=eyeMotion(188)
  let previous=0,count=0,held=0
  const peaks=[]
  for(let i=0;i<120*60;i++){
    const {blink,x,y,pupil}=step(1/120)
    assert.ok(blink>=0&&blink<=1&&Math.abs(x)<.41&&Math.abs(y)<.24&&Math.abs(pupil)<.026)
    if(blink>=.98&&previous<.98)count++
    if(blink>.1)held++
    else if(held){peaks.push(held);held=0}
    previous=blink
  }
  assert.ok(count>=7&&count<30)
  assert.ok(peaks.every(n=>n>12&&n<50))
  for(const [x,y] of [[.47,-.27],[-.35,.28]]){
    let sample
    for(let i=0;i<30;i++)sample=step(1/60,{x,y})
    assert.ok(Math.abs(sample.x-x)<.028&&Math.abs(sample.y-y)<.028)
  }
  let back
  for(let i=0;i<25;i++)back=step(1/60)
  assert.ok(Math.hypot(back.x,back.y)<.08)
})

test('idle closes the visible lids and lifts the cheeks over a clothing contact mesh',()=>{
  const settings={preset:'lena'},model=head.apply({positions:data.anchor},settings)
  const original=model.positions.slice(),geometry=new BufferGeometry()
  geometry.setIndex(new BufferAttribute(data.triangles,1))
  geometry.setAttribute('position',new BufferAttribute(model.positions,3))
  geometry.setAttribute('normal',new BufferAttribute(normals(original,data.triangles),3))
  const tint=new Float32Array(original.length)
  geometry.setAttribute('pigment',new BufferAttribute(tint,3))
  geometry.computeBoundingBox();geometry.computeBoundingSphere()
  const preview=eyePreview({head,anchor:data.anchor},geometry,{tint,moveEyes(){}},model,settings)
  const mask=Uint8Array.from({length:data.vertexCount},(_,i)=>Math.abs(original[3*i+1]-.55)<.01)
  const patch=createPatch(data)(mask)
  reconstruct(patch,original,geometry.attributes.normal.array,mask)
  assert.ok(patch.count>patch.base)
  const step=eyeMotion(188)
  let sample
  for(let i=0;i<45;i++){
    sample=step(.066)
    if(sample.blink===1)break
  }
  assert.equal(sample.blink,1)
  preview.update(sample)
  const contact=contactSurface()
  for(const mapped of [false,true]){
    const source=mapped?geometry.clone():geometry
    if(mapped){
      source.userData.toWelded=data.baseIndex
      for(const [key,a] of Object.entries(geometry.attributes))
        source.setAttribute(key,new BufferAttribute(expand(a.array,data.baseIndex),3))
    }
    const {position,normal}=contact.update(source,patch).attributes
    const y=id=>position.getY(mapped?data.baseIndex.indexOf(id):id)
    for(const [upper,lower] of [[917,871],[3988,3942]]){
      assert.ok(original[3*upper+1]-original[3*lower+1]>.005)
      assert.ok(y(upper)-y(lower)<.0005)
      assert.ok(y(lower)>original[3*lower+1])
    }
    assert.ok(y(5111)>original[3*5111+1]+.0001)
    const {base,weld}=mapped?patch.uvLayout():patch
    assert.equal(position.getY(base),patch.positions[3*(weld?weld[base]:base)+1])
    assert.deepEqual(normal.array.subarray(0,base*3),source.attributes.normal.array)
    if(mapped)source.dispose()
  }
  preview.restore()
  assert.deepEqual(contact.update(geometry,patch).attributes.position.array.subarray(0,original.length),original)
  assert.deepEqual(model.positions,original)
  contact.dispose();geometry.dispose()
})

test('preview pose respects asymmetric gaze, manual blinks and expression layers',async()=>{
  const {eyeChannels}=await import('../src/portrait/eye-motion.ts')
  const settings={preset:'kai',anatomy:{left:{lidUpper:77},right:{lidLower:-65}},
    expression:{smile:.4,blinkR:1,widen:.15},rawExpression:{eyeLookLeftL:.3,eyeLookLeftR:.1}}
  const authored=head.apply({positions:data.anchor},settings).head
  const raw=authored.raw.slice(),original=authored.anchor.slice()
  const id=n=>head.rawControls.indexOf(n)
  const step=eyeChannels(head.rawControls,authored.raw),pose=head.previewPose(settings)
  const moving=step({x:.18,y:.11,blink:.44})
  assert.equal(moving[id('eyeBlinkR')],1)
  // A positive rig offset subtracts from the existing leftward channel.
  assert.ok(Math.abs(moving[id('eyeLookLeftL')]-.12)<1e-5)
  assert.equal(moving[id('eyeLookLeftR')],raw[id('eyeLookLeftR')])
  const full=step({x:0,y:.055,blink:1})
  const closed=pose(full)
  assert.ok(closed.every(Number.isFinite))
  assert.equal(full[id('eyeWidenL')],0)
  const expected=head.apply({positions:data.anchor},{...settings,expression:{smile:.4,blink:1}}).head.anchor
  assert.deepEqual(closed.subarray(0,expected.length),expected)
  assert.deepEqual(authored.raw,raw)
  assert.deepEqual(authored.anchor,original)
})

test('procedural detail is repeatable, affects the iris only and wraps at a full rotation',()=>{
  const editor=irisEditor(1)
  try{
    editor.update({})
    const {data,width}=editor.map.image,initial=data.slice()
    for(const id of ['eyeFibres','eyeFractal','eyeCrypts','eyeFurrows','eyeRelief','eyeInnerMix','eyeRotation','eyeSeed']){
      editor.update({[id]:93})
      assert.ok(data.some((v,i)=>v!==initial[i]),id)
      assert.deepEqual(data.subarray(0,width*4*100),initial.subarray(0,width*4*100),id)
    }
    const seeded=data.slice()
    editor.update({eyeRotation:360})
    assert.deepEqual(data,initial)
    editor.update({eyeSeed:93})
    assert.deepEqual(data,seeded)
  }finally{editor.map.dispose()}
})
