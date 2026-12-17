import test from 'node:test'
import assert from 'node:assert/strict'
import {MeshPhysicalMaterial,ShaderLib,Vector3} from 'three'
import {enamelLight} from '../../src/extremities/enamel-light.js'
import {shadeNail} from '../../src/extremities/nail-contact.js'

function build(material){
  const shader={uniforms:{},vertexShader:ShaderLib.physical.vertexShader,fragmentShader:ShaderLib.physical.fragmentShader}
  material.onBeforeCompile(shader)
  return shader
}

test('turning polish reflections on and off retains toe fold contact',()=>{
  const enamel=new MeshPhysicalMaterial(),update=enamelLight()
  shadeNail(enamel)
  const original=enamel.onBeforeCompile
  for(const power of [0,100,20,0,100,0]){
    update({polishPower:power,polishStrip:true,keySpot:true,keyFlag:true,keyTarget:[1,2,3]},[{enamel}])
    const shader=build(enamel)
    assert.equal(shader.vertexShader.split('attribute vec3 nailContact;').length,2)
    assert.match(shader.fragmentShader,/outgoingLight\*=exp\(-vNailContact\)/)
    assert.equal(!!shader.uniforms.polishCards,!!power)
    assert.ok(!shader.uniforms.polishPlane)
    assert.doesNotMatch(shader.fragmentShader,/polishPlane/)
    if(power)assert.equal(shader.uniforms.polishCards.value.length,12)
    if(!power)assert.equal(enamel.onBeforeCompile,original)
  }
  enamel.dispose()
})

test('polish lighting is optional, shared by a pair and independent between figures',()=>{
  const plates=Array.from({length:3},()=>({enamel:new MeshPhysicalMaterial()}))
  const [a,b,c]=plates.map(p=>p.enamel)
  const update=enamelLight()
  const pair=plates.slice(0,2)
  const key=a.customProgramCacheKey()
  for(const polishPower of [undefined,0,-1,Infinity,'50']){
    update({polishPower},pair)
    assert.equal(a.version,0)
    assert.equal(build(a).fragmentShader,ShaderLib.physical.fragmentShader)
  }
  update({polishPower:100},pair)
  assert.notEqual(a.customProgramCacheKey(),key)
  const shader=build(a)
  assert.match(shader.fragmentShader,/clearcoatSpecularIndirect\+=polishRadiance/)
  assert.match(shader.fragmentShader,/reflectedLight.indirectSpecular\+=polishRadiance/)
  const u=shader.uniforms.polishCards
  assert.equal(u,build(b).uniforms.polishCards)
  const other=enamelLight()
  other({polishPower:100},[plates[2]])
  assert.notEqual(u,build(c).uniforms.polishCards)
  const initial=u.value.map(v=>v.toArray())
  const version=a.version
  update({polishPower:50,polishAngle:42},pair)
  assert.equal(a.version,version)
  assert.notDeepEqual(u.value[0].toArray(),initial[0])
  assert.equal(u.value[0].w,initial[0][3]*.5)
  assert.deepEqual(build(c).uniforms.polishCards.value[0].toArray(),initial[0])
  update({polishPower:50,exposure:1},pair)
  assert.deepEqual(u.value.map(v=>v.toArray()),initial)
  update({},pair)
  assert.equal(a.customProgramCacheKey(),key)
  assert.equal(build(b).fragmentShader,ShaderLib.physical.fragmentShader)
  plates.forEach(p=>p.enamel.dispose())
})

test('reflection frames stay orthonormal and finite at the slider limits',()=>{
  const enamel=new MeshPhysicalMaterial(),update=enamelLight()
  for(const v of [-500,0,500,NaN]){
    update({polishPower:100,polishAngle:v,polishElevation:v,polishSize:v},[{enamel}])
    const cards=build(enamel).uniforms.polishCards.value
    for(let i=0;i<cards.length;i+=3){
      const [d,u,w]=cards.slice(i,i+3).map(c=>new Vector3().copy(c))
      for(const vec of [d,u,w])assert.ok(Math.abs(vec.length()-1)<1e-12)
      assert.ok(d.distanceTo(u.cross(w))<1e-12)
      for(const c of cards.slice(i,i+3))assert.ok(c.w>0&&Number.isFinite(c.w))
    }
  }
  enamel.dispose()
})

test('switching the finger strip reuses the program and restores the original lamps exactly',()=>{
  for(const fingers of [false,true]){
    const update=enamelLight({fingers})
    const enamel=new MeshPhysicalMaterial(),plates=[{enamel}]
    const wide={polishPower:85},strip={...wide,polishStrip:true}
    update(wide,plates)
    const {version}=enamel,shader=build(enamel)
    const cards=shader.uniforms.polishCards
    const values=()=>cards.value.map(v=>v.toArray())
    const before=values()
    update(strip,plates)
    if(fingers){
      assert.ok(cards.value[12].w>0&&cards.value[15].w>0)
      assert.ok(cards.value[2].w<before[2][3])
      assert.ok(cards.value[5].w<before[5][3])
      update({...strip,polishPower:0},plates)
      assert.ok(cards.value.every((v,i)=>i%3||v.w===0))
    }else assert.deepEqual(values(),before)
    update(wide,plates)
    assert.deepEqual(values(),before)
    update({...wide,polishStrip:'true'},plates)
    assert.deepEqual(values(),before)
    assert.equal(build(enamel).uniforms.polishCards,cards)
    assert.equal(enamel.version,version)
    enamel.dispose()
  }
})

test('the near strip follows the key aim and distance even with unchanged polish',()=>{
  const update=enamelLight({fingers:true})
  const enamel=new MeshPhysicalMaterial(),plates=[{enamel}]
  const look={polishPower:75,polishStrip:true,keyTarget:[.2,1,.4],keyDistance:50}
  update(look,plates)
  const {version}=enamel,shader=build(enamel)
  const {polishPlane,polishCards}=shader.uniforms
  const cards=polishCards.value.map(v=>v.toArray())
  const distant=[0,0,0,0]
  assert.deepEqual(polishPlane.value.toArray(),distant)
  look.keySpot=true
  update(look,plates)
  assert.deepEqual(polishPlane.value.toArray(),[.2,1,.4,2])
  look.keyTarget[0]=-.4
  look.keyFlag=true
  update(look,plates)
  assert.deepEqual(polishPlane.value.toArray(),[-.4,1,.4,2])
  for(const [keyDistance,w] of [[100,1],[-2,4],[600,1/3],[Infinity,100/60]]){
    update({...look,keyDistance},plates)
    assert.equal(polishPlane.value.w,w)
  }
  assert.deepEqual(polishCards.value.map(v=>v.toArray()),cards)
  for(const invalid of [{keySpot:false},{polishStrip:false},{polishPower:0},
    {keyTarget:null},{keyTarget:[1,2]},{keyTarget:[1,Infinity,2]},{keyTarget:new Array(3)}]){
    update({...look,...invalid},plates)
    assert.deepEqual(polishPlane.value.toArray(),distant)
    update(look,plates)
    assert.deepEqual(polishPlane.value.toArray(),[-.4,1,.4,2])
  }
  assert.equal(build(enamel).uniforms.polishPlane,polishPlane)
  assert.equal(enamel.version,version)
  enamel.dispose()
})

test('direction, spread and intensity move the entire finger strip as one studio rig',()=>{
  const update=enamelLight({fingers:true})
  const enamel=new MeshPhysicalMaterial(),plates=[{enamel}]
  const base={polishStrip:true,polishPower:100,polishAngle:0,polishElevation:0}
  update(base,plates)
  const cards=build(enamel).uniforms.polishCards.value
  const ref=cards.map(c=>c.clone())
  const rad=v=>Math.PI*v/180
  for(const [polishAngle,polishElevation,polishSize] of [[-180,-80,45],[24.5,12.5,110],[180,80,180]]){
    update({...base,polishAngle,polishElevation,polishSize,polishPower:50},plates)
    const scale=polishSize/100
    const key=new Vector3().setFromSphericalCoords(1,rad(90-polishElevation),rad(polishAngle))
    assert.ok(key.distanceTo(cards[0])<1e-12)
    cards.forEach((card,i)=>{
      const expected=new Vector3().copy(ref[i])
        .applyAxisAngle(new Vector3(1,0,0),-rad(polishElevation))
        .applyAxisAngle(new Vector3(0,1,0),rad(polishAngle))
      assert.ok(expected.distanceTo(card)<1e-12)
      const w=i%3?Math.sin(scale*Math.asin(ref[i].w)):.5*ref[i].w/(scale*scale)
      assert.ok(Math.abs(w-card.w)<1e-12)
    })
  }
  enamel.dispose()
})
