import test from 'node:test'
import assert from 'node:assert/strict'
import {Vector3} from 'three'
import {rig} from '../../scripts/qa/shape.mjs'
import {calculate,project} from '../../src/app/models.js'
import {applyPetiteFit} from '../../src/survey/petite-fit.js'
import {createDynamics} from '../../src/dynamics/engine.js'
import {createGarment} from '../../src/clothing/wardrobe.js'
import {meshPattern} from '../../src/clothing/pattern.js'
import {bandEdge,bandCoordinate,hasPressure,garmentContacts,prepareContacts,createWaistContact,
  indentation,legacyCuff,hasContacts,contactSignature,fittedBandKeys} from '../../src/clothing/contact.js'

const body=await rig(),state=applyPetiteFit(project('asian')),model=calculate(body,state)
assert.equal(state.pose,'asianFitted')
const tools=(...items)=>({garments:garmentContacts({items})})
const peak=(frame,side='l')=>frame.garmentPressure.find(p=>p.side===side).peak
function delta(pos,i){
  const k=i*3,p=model.positions
  return Math.hypot(pos[k]-p[k],pos[k+1]-p[k+1],pos[k+2]-p[k+2])
}

test('Clothing preview displaces only the selected leg, with unchanged skeleton and authored body',()=>{
  const engine=createDynamics(body,model),item=createGarment('stocking',{side:'left'}),initial=model.positions.slice()
  const frame=engine.garments(model,{},tools(item))
  assert.equal(frame.joints,model.joints)
  assert.equal(frame.rotations,model.rotations)
  assert.equal(frame.dynamics,undefined)
  assert.deepEqual(initial,model.positions)
  assert.equal(frame.garmentPressure.length,1)
  assert.ok(peak(frame)>.001&&peak(frame)<.0025)
  assert.ok(frame.refinement.count>model.positions.length/3)
  for(const i of engine.regions.legs)if(engine.ids.side[i]==='r')assert.equal(delta(frame.positions,i),0)
  for(const i of engine.regions.feet)assert.equal(delta(frame.positions,i),0)
  const p=frame.positions.slice()
  item.regions.band.material.opacity=0
  assert.deepEqual(engine.garments(model,{},tools(item)).positions,p)
  assert.equal(engine.garments(model,{legs:0},tools(item)).refinement,undefined)
  item.visible=false
  assert.equal(hasPressure({items:[item]}),false)
  assert.equal(engine.garments(model,{},tools(item)),model)
  assert.equal(hasPressure(undefined),false)
})

test('Rest length, stiffness, clearance and the authored indentation limit affect pressure independently',()=>{
  const item=createGarment('ribbon'),c=item.regions.band.contact
  const depth=()=>indentation(garmentContacts({items:[item]})[0],1)
  const d=depth()
  c.ratio=94
  assert.ok(depth()<d)
  c.ratio=88
  c.stiffness*=2
  assert.ok(depth()>d)
  c.depth=.5
  assert.ok(depth()<.0005)
  item.regions.whole.fit.offset=5
  assert.equal(depth(),0)
  c.ratio=101
  assert.equal(hasPressure({items:[item]}),false)
})

test('Lifting one arc releases local pressure over time without releasing the opposing skin',()=>{
  const engine=createDynamics(body,model),item=createGarment('stocking')
  const input=tools(item)
  input.contactTime=0
  input.contactAt=()=>1
  const first=engine.garments(model,{},input).positions.slice()
  const near=engine.regions.legs.filter(i=>engine.ids.side[i]==='l'&&delta(first,i)>.001)
  const front=near.filter(i=>body.anchor[3*i+2]>.04)
  const back=near.filter(i=>body.anchor[3*i+2]<-.015)
  assert.ok(front.length>3&&back.length>3)
  input.contactAt=(id,side,p)=>side==='l'&&p.z>.02?0:1
  input.contactTime=20
  const second=engine.garments(model,{},input)
  assert.ok(engine.recovering())
  const i=front[0]
  assert.ok(delta(second.positions,i)>0&&delta(second.positions,i)<delta(first,i))
  let frame
  for(let k=2;k<18;k++){
    input.contactTime=20*k
    frame=engine.garments(model,{},input)
  }
  assert.equal(engine.recovering(),false)
  for(const i of front)assert.equal(delta(frame.positions,i),0)
  for(const i of back)assert.equal(delta(frame.positions,i),delta(first,i))
  input.contactAt=()=>1
  assert.deepEqual(engine.garments(model,{},input).positions,first)
})

test('Ribbon slide and tilt follow the same coordinates as the fitted shell',()=>{
  const engine=createDynamics(body,model),item=createGarment('ribbon')
  const {fit,contact}=item.regions.band
  const center=()=>bandEdge(fit.height)-contact.width*.0005
  const near=i=>Math.abs(bandCoordinate(...body.anchor.subarray(i*3,i*3+3),fit.tilt)-center())<.001
  const old=engine.regions.legs.filter(i=>engine.ids.side[i]==='l'&&near(i))
  const first=engine.garments(model,{},tools(item))
  assert.ok(old.length&&old.every(i=>delta(first.positions,i)>.001))
  fit.height=5;fit.tilt=15
  const next=engine.garments(model,{},tools(item))
  assert.equal(first.refinement,next.refinement)
  assert.ok(old.every(i=>delta(next.positions,i)===0))
  const active=engine.regions.legs.filter(i=>engine.ids.side[i]==='l'&&near(i))
  assert.ok(active.length&&active.every(i=>delta(next.positions,i)>.001))
})

test('Waist pressure follows the fitted elastic edge and releases when cloth lifts',()=>{
  const engine=createDynamics(body,model),item=createGarment('skirt')
  const waist=createWaistContact(body),mesh=meshPattern(item.pattern,{body,frame:model,item})
  item.regions.whole.contact.recovery=0
  const input={...tools(item),contactAt:(id,s,a)=>waist.contact(s,a),contactTime:0}
  waist.update(mesh,mesh,model)
  assert.ok(peak(engine.garments(model,{},input),'waist')>.0005)
  for(const i of mesh.pins)mesh.positions[i*3+1]+=.05
  waist.update(mesh,mesh,model)
  assert.equal(peak(engine.garments(model,{},input),'waist'),0)
  for(const panel of item.pattern.panels)panel.points[0].elastic.enabled=false
  assert.equal(hasPressure({items:[item]}),false)
})

test('Drafted elastic follows pinned shoulder and panel edges in the live skin patch',()=>{
  const engine=createDynamics(body,model)
  for(const type of ['shirt','dress','custom']){
    const item=createGarment(type),panel=item.pattern.panels[0]
    const edge=panel.points[0],contact=item.regions.whole.contact
    const enabled=()=>hasPressure({items:[item]})
    assert.equal(enabled(),false)
    contact.enabled=true
    assert.equal(enabled(),false)
    edge.elastic={enabled:true,ratio:.9,strength:.7}
    assert.equal(enabled(),true)
    const binding=createWaistContact(body)
    function cut(){
      const layout=meshPattern(item.pattern,{body,frame:model,item})
      binding.update(layout,layout,model)
      return layout
    }
    const input={...tools(item),elasticEdges:id=>id===item.id?binding.elasticEdges():null,contactTime:0}
    const preview=()=>engine.garments(model,{},input)
    if(type==='custom'){
      cut()
      assert.equal(preview().refinement,undefined,'A floating panel must not touch the skin')
      panel.offsetZ=-24
    }
    const mesh=cut()
    const frame=preview()
    assert.ok(peak(frame,'edge')>.001)
    const path=binding.elasticEdges()
    assert.equal(path.length,mesh.elastic.length)
    const close=path.some(({a})=>a.triangle.some(i=>delta(frame.positions,i)>.0005))
    assert.ok(close)
    for(const i of engine.regions.legs)assert.equal(delta(frame.positions,i),0)
    assert.equal(preview().refinement,frame.refinement)
    for(const i of mesh.pins)mesh.positions[3*i+1]+=.06
    binding.update(mesh,mesh,model)
    input.contactTime+=30
    const during=preview()
    assert.ok(engine.recovering())
    assert.ok(peak(during,'edge')<peak(frame,'edge'))
    for(let i=0;i<8;i++){input.contactTime+=30;preview()}
    assert.equal(engine.recovering(),false)
    assert.equal(preview().refinement,undefined)
    // A body-only bake has no cloth position samples.
    assert.equal(engine.garments(model,{},structuredClone(tools(item))).refinement,undefined)
    edge.pin=false
    assert.equal(enabled(),false)
    edge.pin=true
    edge.elastic.ratio=1
    assert.equal(enabled(),false)
  }
})

test('Animation and live contact coexist with the ring, while tools remain cloneable for bakes',()=>{
  const engine=createDynamics(body,model),item=createGarment('stocking')
  const input=structuredClone({...tools(item),ring:{key:'upperarm_l',t:.5,depth:2,width:24}})
  const output=engine.step(model,{},input)
  assert.equal(output.dynamics.bands.length,1)
  assert.ok(output.dynamics.bands[0].peak>0)
  assert.ok(peak(output)>.001)
  assert.ok(peak(output,'r')>.001)
  const cached={...output,baked:true}
  assert.equal(engine.garments(cached,{},input),cached)
  assert.equal(engine.step(cached,{},input),cached)
})

test('6, 8, 10 and 12 mm rings each produce a distinct profile',()=>{
  const engine=createDynamics(body,model)
  let last
  for(const width of [6,8,10,12]){
    const ring={key:'thigh_l',t:.58,width,depth:1.5}
    const frame=engine.step(model,{self:false},{ring})
    if(last)assert.ok(frame.positions.some((v,k)=>Math.abs(v-last[k])>.0001))
    assert.ok(frame.refinement.positions.every(Number.isFinite))
    last=frame.positions.slice()
  }
})

test('Dynamics pressure map projects elastic load only on the contacting side',()=>{
  const engine=createDynamics(body,model),item=createGarment('ribbon',{side:'left'})
  const input={...tools(item),pressureMap:true}
  const frame=engine.step(model,{self:false},input)
  const map=frame.dynamics.pressure
  assert.ok(map.every(Number.isFinite))
  const legs=engine.regions.legs
  assert.ok(legs.some(i=>engine.ids.side[i]==='l'&&map[i]>.1))
  assert.ok(legs.every(i=>engine.ids.side[i]==='l'||!map[i]))
  const released=engine.step(model,{self:false},{...input,contactAt:()=>0,contactTime:9})
  assert.ok(legs.every(i=>released.dynamics.pressure[i]===0))
})

test('Exposed skin rises inside an actual stocking run and settles while the knit lifts',async()=>{
  const {createFitted}=await import('../../src/clothing/fitted.js')
  const engine=createDynamics(body,model),item=createGarment('stocking')
  item.regions.band.contact.enabled=false
  const shell=createFitted(body,item)
  let time=0
  function advance(){
    const prepared=prepareContacts({items:[item]},()=>shell,model)
    const frame=engine.garments(model,{},{...prepared,contactTime:time+=1000/60})
    shell.update(frame,item,1/60)
    return frame
  }
  function legPoint(){
    let d=Infinity,index=0
    for(let i=0;i<shell.positions.length;i+=3){
      const distance=(shell.positions[i]-.1)**2+(shell.positions[i+1]-.34)**2+(shell.positions[i+2]-.08)**2
      if(distance<d){d=distance;index=i/3}
    }
    return index
  }
  try{
    assert.equal(advance(),model)
    assert.equal(shell.tear(legPoint()),true)
    const raised=advance()
    assert.equal(raised.garmentPressure[0].id,item.id)
    assert.ok(raised.garmentPressure[0].rise>.0013)
    const index=legPoint(),target=shell.positions.slice(3*index,3*index+3)
    target[2]+=.07
    shell.pull(index,target)
    let current
    for(let i=0;i<10;i++)current=advance()
    assert.ok(current.garmentPressure[0].rise<.0001)
    shell.release()
    for(let i=0;i<45;i++)current=advance()
    assert.ok(current.garmentPressure[0].rise>.0013)
    shell.repair()
    assert.equal(advance(),model)
  }finally{shell.dispose()}
})

test('A fitted cincher loads only the worn waist and releases without changing the saved body',()=>{
  const engine=createDynamics(body,model),tunic=createGarment('suntunic')
  const initial=model.positions.slice()
  assert.equal(engine.garments(model,{},tools(tunic)),model)
  Object.assign(tunic.regions.belt.contact,{enabled:true,depth:12,width:72,ratio:80,stiffness:120})
  const worn=engine.garments(model,{},tools(tunic))
  assert.ok(peak(worn,'waist')>0&&peak(worn,'waist')<=.012)
  assert.notDeepEqual(worn.positions,initial)
  assert.equal(worn.joints,model.joints)
  for(const i of engine.regions.legs)assert.equal(delta(worn.positions,i),0)
  tunic.visible=false
  assert.equal(engine.garments(model,{},tools(tunic)),model)
  assert.deepEqual(model.positions,initial)
})

test('Wide bands retain the same compression alongside stockings and respect the width limit',()=>{
  const engine=createDynamics(body,model),tunic=createGarment('suntunic'),stocking=createGarment('stocking')
  Object.assign(tunic.regions.belt.contact,{enabled:true,depth:24,width:80,ratio:68,stiffness:150})
  const single=peak(engine.garments(model,{},tools(tunic)),'waist')
  assert.ok(single>.015&&single<=.024)
  assert.equal(peak(engine.garments(model,{},tools(tunic,stocking)),'waist'),single)
  tunic.regions.belt.contact.width=26
  assert.ok(peak(engine.garments(model,{},tools(tunic,stocking)),'waist')<=.026*.32)
})

function calf(engine){
  const target=new Vector3(.1,.34,.08),p=new Vector3()
  const distance=i=>p.fromArray(body.anchor,3*i).distanceToSquared(target)
  const index=engine.regions.legs.reduce((a,b)=>distance(b)<distance(a)?b:a)
  return {index,center:p.fromArray(body.anchor,3*index)}
}

test('Committed relief is ready before the first fitted layer and respects current cuts and local drafts',()=>{
  const engine=createDynamics(body,model),{center}=calf(engine)
  const item=createGarment('stocking'),wardrobe={items:[item]}
  item.regions.band.contact.enabled=false
  item.regions.leg.damage.enabled=false
  const mark={id:1,kind:'opening',region:'leg',side:'l',point:center.toArray(),
    normal:[0,0,1],tangent:[0,1,0],width:.034,length:.062,seed:7,progress:1}
  const overlapping={...mark,id:2}
  item.damageBake={version:1,generator:1,chart:1,marks:[mark,overlapping]}
  const tools=prepareContacts(wardrobe,undefined,model)
  assert.ok(hasContacts(wardrobe))
  assert.equal(tools.garments.length,0)
  assert.equal(tools.patches.length,2)
  assert.equal(tools.contactAt(item.id,'l',center),0)
  assert.equal(tools.contactAt('another layer','l',center),1)
  const pose=engine.garments(model,{},tools)
  assert.ok(pose.garmentPressure[0].rise>.0013)
  assert.equal(pose.garmentPressure[1].rise,0)
  assert.ok(engine.step(model,{},tools).garmentPressure[0].rise>.0013)
  assert.equal(engine.garments(model,{legs:0},tools),model)
  const key=structuredClone(contactSignature(wardrobe))
  const repaired=()=>({tearFields:()=>[]})
  assert.equal(prepareContacts(wardrobe,repaired).patches.length,0)
  assert.equal(hasContacts(wardrobe,repaired),false)
  assert.deepEqual(contactSignature(wardrobe),key)
  item.side='right'
  assert.equal(prepareContacts(wardrobe).patches.length,0)
  item.side='both'
  item.damageBake.marks=[{...mark,point:[.1,.8,.1]},{...overlapping,kind:'run',progress:.8}]
  assert.equal(prepareContacts(wardrobe).patches.length,0)
})

test('Grips share a local travel cap and release after the last source lets go',()=>{
  const engine=createDynamics(body,model),{index,center}=calf(engine)
  const item=createGarment('stocking'),wardrobe={items:[item]}
  item.regions.band.contact.enabled=false
  const grip={id:1,center,side:'l',radius:.07,grip:1,vector:[.2,0,0]}
  let attached=1,held=true,time=0
  const layer=()=>({gripContacts:()=>held?[grip,{...grip,id:2}]:[],contact:()=>attached})
  const advance=(settings={})=>engine.garments(model,settings,{
    ...prepareContacts(wardrobe,layer,model),contactTime:time+=1000/60
  })
  const original=model.positions.slice()
  const loaded=advance()
  assert.ok(Math.abs(delta(loaded.positions,index)-.008)<1e-6)
  assert.ok(engine.regions.legs.filter(i=>engine.ids.side[i]==='r').every(i=>delta(loaded.positions,i)===0))
  assert.equal(engine.recovering(),false)
  held=false
  assert.equal(hasContacts(wardrobe,layer),false)
  assert.ok(delta(advance().positions,index)>0)
  assert.equal(engine.recovering(),true)
  for(let i=0;i<80&&engine.recovering();i++)advance()
  assert.equal(engine.recovering(),false)
  assert.equal(engine.retained(),false)
  assert.equal(advance(),model)
  held=true
  attached=0
  assert.equal(advance(),model)
  attached=1
  assert.equal(advance({softness:0}),model)
  assert.notEqual(advance(),model)
  item.visible=false
  assert.equal(advance(),model)
  assert.equal(engine.retained(),false)
  assert.deepEqual(model.positions,original)
})

test('Legacy compression only contributes where a fitted replacement is absent',()=>{
  const look={stockings:1,stockTop:54,clothing:true},item=createGarment('stocking')
  const wardrobe={items:[item]}
  item.regions.band.fit.highTop=true
  assert.equal(legacyCuff(look,wardrobe),null)
  assert.equal(prepareContacts(wardrobe).garments.length,0)
  item.visible=false
  assert.equal(legacyCuff(look,wardrobe),bandEdge(54)-.0125)
  look.clothing=false
  assert.equal(legacyCuff(look,wardrobe),null)
})

test('Fitted drape keys retain their legacy JSON while pressure inputs stay independent of the garment type',()=>{
  const items=[createGarment('ribbon'),createGarment('stocking')]
  const previous=items.map(({type,side,regions})=>{
    const {width,ratio,stiffness,depth,bulge,recovery}=regions.band.contact
    const {height=54,tilt=0}=regions.band.fit
    return {type,side,width,ratio,stiffness,depth,bulge,recovery,height,tilt,offset:regions.whole.fit.offset??0}
  })
  assert.equal(JSON.stringify(fittedBandKeys({items})),JSON.stringify(previous))
  const prepared=prepareContacts({items})
  assert.ok(prepared.garments.every(c=>!('type' in c)))
})
