// PROJECT=/path/to/actor.ultrahuman DRAPE=/path/to/fit.json node scripts/hair-studio/orbit-check.mjs
// Uses an ephemeral browser, an already-running local editor, and the real fitted
// Hybrid scene. Pixel readbacks intentionally synchronize draws. These are NOT
// frame times. Time the selector alone and the render callback separately.
import assert from 'node:assert/strict'
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs'
import {resolve} from 'node:path'
import {chromium} from 'playwright-core'
import {sectionSelection,fadeStart,fadeEnd} from '../../src/hair-studio/locks/render-sections.js'
import {resolution,viewDirections,blockSize,blocksPerFiber} from '../../src/hair-studio/locks/view-bins.js'

// EDGE_ONLY=1 runs without a browser or saved project. A synthetic bitset
// includes isolated views plus overlapping visibility so a mismatched lattice
// ID cannot be hidden by two nearby views of the same hairstyle.
function boundaryChecks(){
  const directions=viewDirections(),vertices=[]
  for(let i=0;i<directions.length;i+=3){
    const v=Array.from(directions.slice(i,i+3)),l=v.reduce((s,x)=>s+Math.abs(x),0)
    vertices.push(v.map(x=>Math.round(resolution*x/l)))
  }
  const count=vertices.length,words=Math.ceil(count*blocksPerFiber/32)
  const masks=new Uint32Array(words*count)
  for(let i=0;i<count;i++)for(let j=0;j<count*blocksPerFiber;j++){
    const id=Math.floor(j/blocksPerFiber),group=j%blocksPerFiber
    if(id===i||group>0&&(id+i)%(group+2)===0)masks[i*words+(j>>>5)]|=1<<(j&31)
  }
  const selection=sectionSelection({exposure:{masks,directions,resolution,blockSize,blocksPerFiber},
    fiberLocks:Uint16Array.from(vertices,(_,i)=>i),rig:{parent:new Int16Array(count)}})
  const epsilon=1e-6,checks={vertices:count,edges:0,samples:0,maxWeightDelta:0,maxMassDelta:0}
  const read=v=>{
    const n=selection.select(...v),weights=new Float32Array(count*blocksPerFiber)
    const data=selection.drawList.image.data
    for(let i=0;i<n;i++)weights[data[i]>>3]=selection.influence[data[i]&7]
    return [weights,selection.represented.image.data.slice()]
  }
  const difference=(a,b)=>a.reduce((max,v,i)=>Math.max(max,Math.abs(v-b[i])),0)
  function across(v,axis){
    const [w,m]=read(v.map((x,i)=>x-axis[i]*epsilon))
    const [next,represented]=read(v.map((x,i)=>x+axis[i]*epsilon))
    checks.samples++
    checks.maxWeightDelta=Math.max(checks.maxWeightDelta,difference(w,next))
    checks.maxMassDelta=Math.max(checks.maxMassDelta,difference(m,represented))
  }
  vertices.forEach((a,i)=>{
    for(const axis of [[1,0,0],[0,1,0],[0,0,1]])across(a,axis)
    for(const b of vertices.slice(i+1)){
      if(a.reduce((s,x,k)=>s+(x-b[k])**2,0)!==2)continue
      checks.edges++
      // Cross every shared edge, then step along it across both fade limits.
      const mid=a.map((x,k)=>(x+b[k])/2),along=a.map((x,k)=>x-b[k])
      const [x,y,z]=mid,[u,v,w]=along
      across(mid,[y*w-z*v,z*u-x*w,x*v-y*u])
      for(const ratio of [fadeStart,fadeEnd]){
        const w=ratio/(1+ratio)
        for(const t of [w,1-w])across(a.map((x,k)=>x-t*along[k]),along)
      }
    }
  })
  selection.drawList.dispose();selection.represented.dispose()
  assert.equal(checks.edges,12*resolution**2)
  assert(checks.maxWeightDelta<.001&&checks.maxMassDelta<.001,'Discontinuous exposure lookup')
  return checks
}
const boundary=boundaryChecks()
console.log('Synthetic section boundaries',boundary)
if(process.env.EDGE_ONLY==='1')process.exit(0)

const {PROJECT,DRAPE,ORIGIN='http://127.0.0.1:5906',OUT='output/playwright/hair-full/orbit-new'}=process.env
assert(PROJECT,'Provide a detached .ultrahuman project')
const number=(key,fallback)=>Number(process.env[key]??fallback)
const frames=number('FRAMES',360),size=number('SIZE',640),span=number('SPAN',.47),tilt=number('TILT',7)
assert(Number.isInteger(frames)&&frames>=4&&Number.isInteger(size)&&size>=128&&span>0&&Math.abs(tilt)<90)
const browser=await chromium.launch({channel:'chrome',headless:true})
try{
  const page=await browser.newPage({viewport:{width:1470,height:974},deviceScaleFactor:1,reducedMotion:'reduce'})
  const errors=[]
  page.setDefaultTimeout(180000)
  page.on('pageerror',e=>errors.push(e.message))
  page.on('console',m=>{
    if(m.type()==='error'||/GL_INVALID|GL_OUT_OF_MEMORY|context lost/i.test(m.text()))errors.push(m.text())
    if(m.text().startsWith('[orbit]'))console.log(m.text())
  })
  await page.route('**/*',route=>{
    const url=new URL(route.request().url())
    if(url.origin!==ORIGIN)return route.abort()
    if(url.pathname==='/detached.ultrahuman')return route.fulfill({path:resolve(PROJECT),contentType:'application/octet-stream'})
    return route.continue()
  })
  await page.goto(ORIGIN+'/editor.html?qa=1&preset=asian&motion=idle')
  await page.waitForFunction(()=>window.forma?.stage?.model&&!forma.loading&&document.documentElement.dataset.ready==='true')
  await page.evaluate(async drape=>{
    const {readProject}=await import('/src/app/storage.js')
    const state=await readProject(new Uint8Array(await (await fetch('/detached.ultrahuman')).arrayBuffer()),forma.library)
    if(!state.look.groom)throw Error('Expected a fitted hairstyle')
    Object.assign(state.look,{showHair:true,head:'none',clothing:true,shade:'studio'})
    if(drape)for(const item of state.wardrobe.items){
      const fit=drape.find(r=>r.id===item.id)
      if(fit?.preview)item.drape=fit.preview
    }
    await forma.replace(state,{newProject:true})
    if(forma.saveId||forma.motion.dynamic)throw Error('Expected detached static project')
    forma.focus('head',false)
    window.clothes=()=>forma.s.wardrobe.items.filter(i=>i.visible).map(i=>[i.type,forma.clothing.restStatus(i.id)??(forma.clothing.baked(i.id)?'Baked':null)])
  },DRAPE?JSON.parse(readFileSync(DRAPE)):null)
  await page.waitForFunction(()=>clothes().every(([,s])=>!['Waiting','Settling…'].includes(s)))
  const project=await page.evaluate(async()=>{
    const {figure,renderer}=forma.stage,st=figure.studio
    st.display('Hybrid')
    await st.ensureLocks()
    st.stop()
    if(!st.hybrid?.mesh.visible||st.view.mesh.visible||!st.locks.exposure)throw Error('Expected fitted Hybrid with exposure masks')
    const gl=renderer.getContext(),ext=gl.getExtension('WEBGL_debug_renderer_info')
    const {groom,hairColor}=forma.s.look
    return {key:st.locks.key,hairColor,width:groom.width,density:groom.density,coverage:groom.coverage??100,clothes:clothes(),
      gpu:ext&&gl.getParameter(ext.UNMASKED_RENDERER_WEBGL),timerIsolated:crossOriginIsolated}
  })
  console.log(project)
  assert(!project.clothes.some(([,s])=>s==='Fit unavailable'))
  const {diagnostic,...report}=await page.evaluate(async ({frames,size,span,tilt})=>{
    const {sectionSelection}=await import('/src/hair-studio/locks/render-sections.js')
    const {stage}=forma,{figure,renderer:r,camera,scene}=stage,st=figure.studio
    const view=st.hybrid,[core,,detail]=view.mesh.children,u=core.material.uniforms
    const gl=r.getContext(),pivot=st.root.localToWorld(camera.position.clone().set(0,1.525,.01))
    if(!camera.isPerspectiveCamera||!u.drawList)throw Error('Expected perspective section renderer')
    const distance=span/(2*Math.tan(camera.fov*Math.PI/360))
    stage.quality.cancel()
    r.setPixelRatio(1);r.setSize(size,size,false)
    camera.aspect=1;camera.updateProjectionMatrix()
    const pointer=pivot.clone(),orientation=camera.matrixWorld.clone()
    function aim(yaw){
      pointer.setFromSphericalCoords(distance,(90-tilt)*Math.PI/180,yaw*Math.PI/180)
      camera.position.copy(pivot).add(pointer)
      camera.lookAt(pivot);camera.updateMatrixWorld()
    }
    aim(0)
    r.shadowMap.needsUpdate=true
    r.render(scene,camera)
    // Keep lighting, camera, card order and all non-hair pixels matched.
    // After a real render at angle n, substitute only n−1's section textures
    // in a second draw at exactly the same angle. This isolates the image
    // difference due to selection from ordinary motion across the frame.
    const probe=sectionSelection(st.locks),original=core.onBeforeRender
    const names=['drawList','represented','influence']
    const live=names.map(k=>u[k].value)
    const swap=prior=>names.forEach((key,i)=>{u[key].value=prior?probe[key]:live[i]})
    let substitute=false,lastCount=0,callbackUs=0
    core.onBeforeRender=function(...args){
      const start=performance.now()
      original.apply(this,args)
      callbackUs=(performance.now()-start)*1000
      if(substitute){
        swap(true)
        detail.geometry.instanceCount=lastCount
      }
    }
    const pixels=size*size,buffer=()=>new Uint8Array(pixels*4)
    function draw(data){
      r.render(scene,camera)
      gl.readPixels(0,0,size,size,gl.RGBA,gl.UNSIGNED_BYTE,data)
      if(gl.getError()!==gl.NO_ERROR||gl.isContextLost())throw Error('GL failure during orbit')
    }
    // Compare the composited RGB image over neutral gray. The editor's GL
    // drawing buffer is premultiplied, including transparent contour hairs.
    function delta(a,b){
      let sum=0,peak=0,over8=0,over24=0
      for(let i=0;i<a.length;i+=4){
        const alpha=.5*(a[i+3]-b[i+3])
        const d=(Math.abs(a[i]-b[i]-alpha)+Math.abs(a[i+1]-b[i+1]-alpha)+Math.abs(a[i+2]-b[i+2]-alpha))/3
        sum+=d;peak=Math.max(d,peak)
        if(d>8)over8++
        if(d>24)over24++
      }
      return {mae:sum/pixels,peak,over8,over24}
    }
    const rows=[],directions=[],zero={mae:0,peak:0,over8:0,over24:0}
    const first=buffer(),held=buffer(),worst=[buffer(),buffer(),buffer()]
    let a=buffer(),b=buffer(),maximum=-1,at=0
    for(let i=0;i<=frames;i++){
      const yaw=i*360/frames
      aim(i===frames?0:yaw)
      const version=u.drawList.value.version,weighted=u.represented.value.version
      draw(b)
      const kind=version!==u.drawList.value.version?'union':weighted!==u.represented.value.version?'weights':'steady'
      const count=detail.geometry.instanceCount
      const measured=callbackUs
      if(i===0)first.set(b)
      else{
        const adjacent=delta(a,b)
        if(kind!=='steady'){
          substitute=true
          draw(held)
          swap(false)
          substitute=false
          detail.geometry.instanceCount=count
        }
        const isolated=kind==='steady'?zero:delta(held,b)
        if(isolated.mae>maximum){
          at=i;maximum=isolated.mae
          worst[0].set(a);worst[1].set(kind==='steady'?b:held);worst[2].set(b)
        }
        rows.push({yaw,kind,count,callbackUs:measured,adjacent,isolated})
        if(i%90===0)console.log('[orbit] '+i+' / '+frames)
      }
      const m=orientation.multiplyMatrices(camera.matrixWorldInverse,view.mesh.matrixWorld).elements
      const dir=[m[2],m[6],m[10]]
      directions.push(dir)
      lastCount=probe.select(...dir)
      if(lastCount!==count||probe.influence.some((v,j)=>Math.abs(v-u.influence.value[j])>1e-4))
        throw Error('Probe and live selector disagree at '+yaw+'° ('+lastCount+' vs '+count+')')
      const next=a;a=b;b=next
    }
    core.onBeforeRender=original
    const seam=delta(first,a)
    function summarize(values){
      if(!values.length)return null
      const sorted=values.toSorted((a,b)=>a-b)
      const q=v=>sorted[Math.ceil(v*sorted.length)-1]
      return {n:values.length,p50:q(.5),p95:q(.95),p99:q(.99),max:sorted.at(-1)}
    }
    // Replay the actual sampled directions with the production selector.
    // This excludes sorting, WebGL uploads, JS readback and shader time.
    const costs={union:[],weights:[],steady:[],orbit:[],stationary:[]}
    for(let pass=0;pass<7;pass++)for(let i=1;i<=frames;i++){
      const dir=directions[i]
      const start=performance.now()
      probe.select(...dir)
      const elapsed=(performance.now()-start)*1000
      if(pass){
        costs[rows[i-1].kind].push(elapsed)
        costs.orbit.push(elapsed)
        const begin=performance.now()
        for(let j=0;j<64;j++)probe.select(...dir)
        costs.stationary.push((performance.now()-begin)*1000/64)
      }
    }
    probe.drawList.dispose();probe.represented.dispose()
    const summary={}
    for(const kind of ['orbit','union','weights','steady']){
      const group=rows.filter(r=>kind==='orbit'||kind===r.kind)
      summary[kind]={callbackUs:summarize(group.map(r=>r.callbackUs)),selectionUs:summarize(costs[kind]),
        adjacent:summarize(group.map(r=>r.adjacent.mae)),isolated:summarize(group.map(r=>r.isolated.mae))}
    }
    const top=key=>rows.toSorted((a,b)=>b[key].mae-a[key].mae).slice(0,5)
    const canvas=document.createElement('canvas')
    canvas.width=size*4;canvas.height=size+36
    const ctx=canvas.getContext('2d')
    ctx.fillStyle='#151820';ctx.fillRect(0,0,canvas.width,canvas.height)
    ctx.fillStyle='#efefef';ctx.font='15px system-ui'
    const labels=['Previous '+((at-1)*360/frames).toFixed(2)+'°','Previous selection at current angle',
      'Current '+rows[at-1].yaw.toFixed(2)+'°','Absolute selection difference × 8']
    for(let col=0;col<4;col++){
      const image=ctx.createImageData(size,size),out=image.data
      for(let i=0;i<pixels;i++){
        const p=4*i,q=4*((size-1-Math.floor(i/size))*size+i%size)
        for(let c=0;c<3;c++){
          const rgb=k=>worst[k][p+c]+.5*(255-worst[k][p+3])
          out[q+c]=col<3?rgb(col):Math.abs(rgb(1)-rgb(2))*8
        }
        out[q+3]=255
      }
      ctx.fillText(labels[col],size*col+8,23,size-16)
      ctx.putImageData(image,col*size,36)
    }
    return {frames,size,span,tilt,seam,summary,stationaryUs:summarize(costs.stationary),sectionCounts:summarize(rows.map(r=>r.count)),
      largestAdjacent:top('adjacent'),largestSelection:top('isolated'),diagnostic:canvas.toDataURL('image/png')}
  },{frames,size,span,tilt})
  mkdirSync(OUT,{recursive:true})
  writeFileSync(resolve(OUT,'peak.png'),Buffer.from(diagnostic.split(',')[1],'base64'))
  writeFileSync(resolve(OUT,'orbit.json'),JSON.stringify({project,boundary,...report,errors},null,2))
  console.log(report.summary,report.stationaryUs,report.seam,report.largestSelection[0],report.largestAdjacent[0])
  assert.deepEqual(errors,[])
  assert(report.seam.mae<.01,'Orbit did not close')
}finally{await browser.close()}
