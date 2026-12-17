// Drive the transform UI. Calculate expected values independently from
// the browser's camera matrices and the coordinates of actual pointer events.
import {chromium} from 'playwright-core'
import {mkdir,writeFile} from 'node:fs/promises'
import assert from 'node:assert/strict'
import * as T from 'three'
const root=process.env.HUMANOIT_URL||'http://127.0.0.1:5848/'
const port=new URL(root).port
const out='output/qa/handles-'+port+'/'
await mkdir(out,{recursive:true})
const browser=await chromium.launch({channel:'chrome'})
const page=await browser.newPage({viewport:{width:1560,height:1000},reducedMotion:'reduce'})
page.setDefaultTimeout(12000)
const report={samples:[],errors:[]}
page.on('pageerror',err=>report.errors.push(err.message))
page.on('console',m=>{if(m.type()==='error')report.errors.push(m.text())})
const ready=()=>page.waitForFunction(()=>window.forma&&!forma.loading&&document.documentElement.dataset.ready==='true',null,{timeout:60000})
const button=name=>page.getByRole('button',{name,exact:true})
const press=async name=>{await button(name).click();await ready()}
const angle=async view=>{await page.locator('select[aria-label="Camera angle"]').selectOption(view);await ready()}
const mode=async name=>{await page.getByRole('group',{name:'Manipulator mode'}).getByRole('button',{name,exact:true}).click();await ready()}
const list=()=>page.locator('[data-handle]').evaluateAll(nodes=>[...new Set(nodes.map(n=>n.dataset.handle))].sort())
const hash=()=>page.evaluate(async()=>[...new Uint8Array(await crypto.subtle.digest('SHA-256',forma.model.head.anchor))].join('.'))
const shot=name=>page.screenshot({path:out+name+'.jpg',quality:92})
const frame=()=>page.evaluate(()=>{
  const m=forma.model,c=forma.stage.camera,marker=forma.markerList().find(v=>v.id===forma.marker)
  const h=forma.body.jointNames.indexOf('head')
  return {p:Array.from(m.positions.subarray(3*marker.vertex,3*marker.vertex+3)),shift:forma.stage.figure.group.position.toArray(),
    posed:[...m.rotations.subarray(4*h,4*h+4)],rest:[...m.restRotations.subarray(4*h,4*h+4)],
    info:forma.body.head.transformInfo(forma.s.head,forma.marker),
    world:c.matrixWorld.toArray(),ip:c.projectionMatrixInverse.toArray(),perspective:c.isPerspectiveCamera,
    rect:document.querySelector('.overlay').parentElement.getBoundingClientRect().toJSON(),
    speed:forma.s.head.markerSpeed??.2,undo:forma.undo.length}
})
async function point(key,t=.47){
  const node=page.locator('[data-handle="'+key+'"]')
  return node.evaluateAll((nodes,t)=>{
    for(const p of nodes){
      if(p.dataset.handle==='scale'){
        const r=p.getBoundingClientRect(),x=r.left+r.width/2,y=r.top+r.height/2
        if(document.elementFromPoint(x,y)?.dataset.handle==='scale')return [x,y]
      }
      const v=p.getPointAtLength(p.getTotalLength()*t).matrixTransform(p.getScreenCTM())
      if(document.elementFromPoint(v.x,v.y)?.dataset.handle===p.dataset.handle)return [v.x,v.y]
    }
  },t)
}
const V=(...args)=>new T.Vector3(...args)
const axes=[V(1,0,0),V(0,1,0),V(0,0,1)]
const norm=(x,lo,hi,scale)=>{const b=Math.max(lo,Math.min(hi,x));return b+scale*Math.tanh((x-b)*.2/scale)}
function measure(before,key,points){
  const {rect,info,speed,perspective}=before
  const cam=perspective?new T.PerspectiveCamera():new T.OrthographicCamera()
  cam.projectionMatrixInverse.fromArray(before.ip)
  cam.projectionMatrix.copy(cam.projectionMatrixInverse).invert()
  cam.matrixWorld.fromArray(before.world)
  const center=V(...before.p).add(V(...before.shift))
  const rot=new T.Quaternion().fromArray(before.posed).multiply(new T.Quaternion().fromArray(before.rest).invert())
  const local=rot.clone().invert()
  const [start,end]=points.map(([x,y])=>{
    const rc=new T.Raycaster()
    rc.setFromCamera({x:2*(x-rect.left)/rect.width-1,y:1-2*(y-rect.top)/rect.height},cam)
    const r=rc.ray
    r.origin.sub(center).applyQuaternion(local);r.direction.applyQuaternion(local)
    return r
  })
  const i=Number(key[1]),u=axes[i]
  if(key[0]==='a'){
    const line=new T.Line3(u.clone().multiplyScalar(-1),u.clone())
    const nearest=r=>{
      const hit=V()
      r.distanceSqToSegment(line.start,line.end,null,hit)
      return hit.dot(u)
    }
    const next=info.translation.slice()
    next[i]=norm(next[i]+1000*speed*(nearest(end)-nearest(start)),info.min[i],info.max[i],10)
    return ['translation',next]
  }
  const basis=k=>V().setFromMatrixColumn(cam.matrixWorld,k).normalize().applyQuaternion(local)
  const plane=new T.Plane(key==='scale'?basis(2):u,0)
  const a=start.intersectPlane(plane,V()),b=end.intersectPlane(plane,V())
  if(key==='scale'){
    const diff=b.sub(a).dot(basis(0).add(basis(1)))*2
    return ['scale',[T.MathUtils.clamp(info.scale+diff,info.minScale,info.maxScale)]]
  }
  if(key[0]==='p'){
    const delta=b.sub(a).multiplyScalar(speed*1000).toArray()
    return ['translation',info.translation.map((v,j)=>i===j?v:norm(v+delta[j],info.min[j],info.max[j],10))]
  }
  const theta=Math.atan2(u.dot(V().crossVectors(a,b)),a.dot(b))*180/Math.PI
  const next=info.rotation.slice()
  next[i]=norm(next[i]+theta*speed,info.minRotation[i],info.maxRotation[i],1)
  return ['rotation',next]
}
async function drag(key,dx,dy,view,t=.5){
  const a=await point(key,t)
  assert.ok(a,'missing handle '+key+' '+view+' '+await list())
  const [x,y]=a,b=await frame(),prior=await hash()
  await page.mouse.move(x,y)
  await page.mouse.down()
  if(key==='r2'){
    const active=await page.locator('[data-handle=r2]').first().evaluate(p=>p.getTotalLength())
    assert.ok(active>435,'active rotation ring '+active)
    await shot(view+'-rotation')
  }
  await page.mouse.move(x+dx,y+dy,{steps:4})
  await page.mouse.up()
  await ready()
  const coords=await page.evaluate(()=>[window.pressXY,window.moveXY])
  const m=await frame(),[field,expected]=measure(b,key,coords)
  const actual=[m.info[field]].flat()
  const err=Math.max(...actual.map((v,i)=>Math.abs(v-expected[i])))
  report.samples.push({key,view,coords,actual,expected,err})
  console.log(view,key,field,err)
  assert.ok(err<(field==='scale'?.00001:field==='rotation'?.035:.004),'Unexpected '+field+' delta')
  assert.notEqual(await hash(),prior)
  assert.equal(m.undo,b.undo+1)
  await press('Undo (⌘Z)')
  assert.equal(await hash(),prior)
}
try{
  await page.goto(root+'?qa=1&preset=ue:Orlando&motion=off&tab=Face&tool=Transform&focus=head')
  await ready()
  await page.evaluate(()=>{
    window.addEventListener('pointerdown',e=>{if(e.target.dataset?.handle)window.pressXY=[e.clientX,e.clientY]},true)
    window.addEventListener('pointermove',e=>{if(e.buttons)window.moveXY=[e.clientX,e.clientY]},true)
  })
  await page.getByRole('combobox',{name:'Region'}).selectOption('eye_L')
  await page.locator('label.toggle').filter({hasText:'Symmetry'}).click()
  for(const view of ['front','threeQuarter','ortho']){
    if(view==='ortho'){await angle('front');await page.locator('.pg-nav-mode').click()}
    else await angle(view)
    await mode('Move')
    const movable=await list()
    await shot(view+'-move')
    if(view==='ortho')assert.deepEqual(movable,['a0','a1','p2'])
    if(view==='threeQuarter')assert.ok(movable.includes('a2')&&movable.includes('p0'))
    await drag(view==='threeQuarter'?'a2':'a0',-16,1,view,.66)
    await drag(view==='threeQuarter'?'p0':'p2',5,-8,view,.37)
    await mode('Rotate')
    if(view==='ortho')assert.deepEqual(await list(),['r2'])
    await shot(view+'-rest')
    await drag('r2',3,-12,view,.62)
    await mode('Scale')
    await drag('scale',16,-8,view)
  }
  await mode('Move')
  const prior=await hash(),n=(await frame()).undo,[x,y]=await point('a0',.6)
  await page.mouse.move(x,y);await page.mouse.down();await page.mouse.move(x+21,y+8)
  assert.notEqual(await hash(),prior)
  await page.keyboard.press('Escape');await page.mouse.up();await ready()
  assert.equal(await hash(),prior);assert.equal((await frame()).undo,n)
  assert.deepEqual(report.errors,[])
  console.log('PASS • 12 gestures, 3 views, 12 undos, Escape')
}finally{
  await writeFile(out+'checks.json',JSON.stringify(report,null,2))
  await shot('last').catch(()=>{})
  await browser.close()
}
