// Continuous measurements use real Dynamic stage updates with no readback,
// encoding or synthetic draws. Paired measurements separately revisit the
// same pose twice, toggling the hair passes and refreshing the shadows.
import {spawn} from 'node:child_process'
import {once} from 'node:events'
import {writeFileSync} from 'node:fs'
import {strict as assert} from 'node:assert'

function summary(values){
  const sorted=values.slice().sort((a,b)=>a-b)
  const q=p=>sorted[Math.ceil(p*sorted.length)-1]
  return {count:values.length,p50:q(.5),p95:q(.95),p99:q(.99),max:sorted.at(-1)}
}
async function measure(page,span,paired){
  const {data,...view}=await page.evaluate(async({span,paired})=>{
    console.log('[test] Measuring '+span+' paired '+paired)
    const {stage,view}=forma,{figure,renderer:r,camera,orbit}=stage,st=figure.studio
    const gl=r.getContext(),ext=gl.getExtension('EXT_disjoint_timer_query_webgl2')
    const pivot=st.root.localToWorld(orbit.target.clone().set(0,span>1.6?.86:span>1?1.23:1.5,.008))
    const offset=pivot.clone().setFromSphericalCoords(span/(2*Math.tan(camera.fov*Math.PI/360)),Math.PI*.49,-.30)
    view.restore({position:pivot.clone().add(offset).toArray(),target:pivot.toArray()})
    r.setPixelRatio(1);r.setSize(1920,1080,false)
    camera.aspect=1920/1080;camera.updateProjectionMatrix()
    const update=stage.update
    const frame=()=>new Promise(requestAnimationFrame)
    const data=[],queries=[]
    for(let i=0;i<30;i++)await frame()
    const target=paired?144:240
    if(ext)gl.getParameter(ext.GPU_DISJOINT_EXT)
    const pixel=new Uint8Array(4)
    function measureDraw(on,draw){
      const row={at:performance.now(),on,t:forma.motion.time}
      const query=ext&&gl.createQuery()
      try{
        if(query)gl.beginQuery(ext.TIME_ELAPSED_EXT,query)
        draw()
      }finally{
        if(query){gl.endQuery(ext.TIME_ELAPSED_EXT);queries.push(query)}
        row.submit=performance.now()-row.at
        row.detail=st.hybrid.stats.detailCount
        row.triangles=r.info.render.triangles
        data.push(row)
      }
    }
    stage.update=function(m,...args){
      if(!m.preview||data.length>=target)return update.call(this,m,...args)
      const draw=()=>update.call(this,m,...args)
      if(!paired)return measureDraw(true,draw)
      // Apply pose and finish its uploads before comparing the two views.
      draw()
      const sync=()=>gl.readPixels(0,0,1,1,gl.RGBA,gl.UNSIGNED_BYTE,pixel)
      sync()
      const was=st.root.visible
      try{
        for(const on of data.length%4?[false,true]:[true,false]){
          st.root.visible=on
          r.shadowMap.needsUpdate=true
          measureDraw(on,()=>stage.render())
          sync()
        }
      }finally{st.root.visible=was}
    }
    try{
      const start=performance.now()
      while(data.length<target){
        await frame()
        if(performance.now()-start>90000)throw Error('Timed out while measuring Dynamic')
      }
      if(ext){
        for(let i=0;i<120&&!gl.getQueryParameter(queries.at(-1),gl.QUERY_RESULT_AVAILABLE);i++)await frame()
        if(!gl.getParameter(ext.GPU_DISJOINT_EXT)&&gl.getQueryParameter(queries.at(-1),gl.QUERY_RESULT_AVAILABLE))
          queries.forEach((q,i)=>data[i].gpu=gl.getQueryParameter(q,gl.QUERY_RESULT)*1e-6)
      }
      return {span,paired,buffer:[gl.drawingBufferWidth,gl.drawingBufferHeight],quality:{...stage.quality.stats},
        shadow:r.shadowMap.enabled,live:st.hybrid.mesh.visible,triangles:st.hybrid.stats.triangles,data}
    }finally{
      stage.update=update
      for(const q of queries)gl.deleteQuery(q)
    }
  },{span,paired})
  assert.deepEqual(view.buffer,[1920,1080])
  assert(view.live)
  const diffs=data.slice(1).map((d,i)=>d.at-data[i].at)
  const fps=(data.length-1)*1000/(data.at(-1).at-data[0].at)
  const gpu=on=>summary(data.filter(d=>d.on===on&&d.gpu!=null).map(d=>d.gpu))
  const details=summary(data.map(d=>d.detail))
  const result={...view,details,submit:summary(data.map(d=>d.submit)),gpu:gpu(true)}
  if(!paired)Object.assign(result,{fps,frame:summary(diffs)})
  if(paired&&data[0].gpu!=null){
    result.noHair=gpu(false)
    const pairs=data.filter(d=>d.on).map((a,i)=>{
      const b=data[4*Math.floor(i/2)+1+i%2]
      assert.equal(b.on,false)
      assert.equal(a.t,b.t)
      if(!view.quality.processing)assert(a.triangles>b.triangles)
      return {gpu:a.gpu-b.gpu,triangles:a.triangles-b.triangles}
    })
    result.hair=summary(pairs.map(row=>row.gpu))
    result.submitted=summary(pairs.map(row=>row.triangles))
  }
  console.log('Dynamic',span,paired?'paired':fps.toFixed(1)+' fps',result.gpu,result.hair||result.frame)
  return {...result,data}
}
async function video(page,out){
  // Read the previously published samples through a dedicated standard
  // decoder. Step the editor through every pose in order, so encoding
  // time and the host's screen refresh never change the animation.
  const close=!!process.env.CLOSE
  const game=process.env.GAME_COMPARE
  const columns=game?(process.env.GAME_MODES||'near,portrait,console').split(',').length:1
  if(game){
    const {attachComparison}=await import('./portrait-shot.mjs')
    await attachComparison(page,game)
  }
  // The four-way review stores every variant on a single video clock.
  const sheet=!!game&&columns===4
  const size=sheet?[1920,2048]:game?[columns*(columns===3?640:800),864]:close?[768,768]:[1280,960]
  const count=await page.evaluate(async({size,close,columns,sheet})=>{
    console.log('[test] Matching clip for capture')
    const f=forma,{stage}=f,{camera,orbit,renderer:r}=stage,st=stage.figure.studio
    f.motion.pause()
    const [{default:Preview},{previewInput},{openPreview}]=await Promise.all([
      import('/src/motion/preview-worker.js?worker'),import('/src/motion/preview-input.js'),import('/src/motion/preview-cache.js')])
    const worker=new Preview({name:'Detached hair movie playback'})
    const input=previewInput(f,f.motion.template)
    input.rebuild=false
    const info=await new Promise((resolve,reject)=>{
      worker.onmessage=({data:d})=>{
        if(d.error)reject(Error(d.stack||d.error))
        if(d.progress!=null&&d.device==='sweater')reject(Error('Movie attempted to rebuild the garment'))
        if(d.ready)resolve(d)
      }
      worker.onerror=e=>reject(Error(e.message))
      worker.postMessage(input)
    })
    if(!info.restored||!info.hairKey||info.hairKey!==st.locks.key)throw Error('Expected the original fitted playback track')
    const client={postMessage(){},release(){worker.terminate()}}
    const player=openPreview(f.runtime.root,f.model,input.items,client,info,null)
    const canvas=document.createElement('canvas')
    canvas.width=size[0];canvas.height=size[1]
    const g=canvas.getContext('2d',{alpha:false})
    const background=g.createLinearGradient(0,0,0,sheet?canvas.height/2:canvas.height)
    background.addColorStop(0,'#252e3b');background.addColorStop(1,'#111721')
    const width=canvas.width/(sheet?2:columns),height=sheet?canvas.height/2:canvas.height
    r.setPixelRatio(1);r.setSize(width,height,false)
    camera.aspect=width/height;camera.updateProjectionMatrix()
    // The portrait follows the head. Anchor to the body group instead,
    // otherwise the last paused pose changes framing between two takes.
    const pivot=stage.figure.group.localToWorld(orbit.target.clone().set(0,1.49,.008))
    const markers=[],anchor=stage.figure.body.anchor
    if(close){
      for(let k=0;k<anchor.length;k+=3){
        if(Math.abs(anchor[k])<.06&&Math.abs(anchor[k+1]-1.38)<.046&&anchor[k+2]>.02)markers.push(k)
      }
      if(!markers.length)throw Error('No collar markers on this model')
    }
    let buffer
    window.movieFrame=async i=>{
      const sample=await new Promise((resolve,reject)=>{
        worker.onmessage=({data})=>data.error?reject(Error(data.error)):resolve(data)
        worker.postMessage({index:i,buffer},buffer?[buffer]:[])
      })
      if(sample.index!==i)throw Error('Incorrect decoded sample')
      client.onmessage({data:sample})
      const model=player.pose(i/info.fps,true)
      if(!model)throw Error('Frame not available')
      buffer=sample.buffer
      if(close){
        // Stabilize against the same upper torso vertices in both takes.
        // No information from hair, simulation time, or prior frames.
        let x=0,y=0,z=0
        for(const k of markers){
          x+=model.positions[k];y+=model.positions[k+1];z+=model.positions[k+2]
        }
        pivot.set(x/markers.length-.081,y/markers.length-.037,z/markers.length+.018)
        stage.figure.group.localToWorld(pivot)
      }
      const yaw=window.gameShot ? .76*Math.sin(2*Math.PI*i/info.count+.5) : close ? -.15 : .54*Math.sin(2*Math.PI*i/info.count)
      const distance=(close ? .292 : .59)/(2*Math.tan(camera.fov*Math.PI/360))
      camera.position.copy(pivot).add(pivot.clone().setFromSphericalCoords(distance,Math.PI*.485,yaw))
      camera.lookAt(pivot);camera.updateMatrixWorld()
      stage.update(model,f.s.look)
      if(window.gameShot){
        window.gameShot(g,i,info.fps,width,height,background)
        return canvas.toDataURL('image/jpeg',.97).split(',')[1]
      }
      g.fillStyle=background;g.fillRect(0,0,canvas.width,canvas.height)
      g.drawImage(r.domElement,0,0)
      if(close){
        const grip=f.s.look.groom.friction??100
        g.fillStyle='#111923f0'
        g.beginPath();g.roundRect(22,22,206,50,10);g.fill()
        g.fillStyle=grip?'#8ee7c7':'#e3e8ee'
        g.beginPath();g.arc(47,47,6,0,Math.PI*2);g.fill()
        g.font='600 21px system-ui'
        g.fillStyle='#f6f8fb'
        g.fillText(grip?'With friction':'Free slide',67,54)
      }
      return canvas.toDataURL('image/jpeg',.97).split(',')[1]
    }
    window.closeMovie=()=>{window.stopGameShot?.();player.dispose();delete window.movieFrame}
    if(info.fps!==30)throw Error('Expected standard 30 Hz clip')
    return info.count
  },{size,close,columns,sheet})
  if(process.env.STILL_CHECK){
    for(const i of [0,40,100])
      writeFileSync(out+'/frame-'+i+'.jpg',Buffer.from(await page.evaluate(i=>movieFrame(i),i),'base64'))
    await page.evaluate(()=>closeMovie())
    return {stills:3,size}
  }
  const ffmpeg=spawn('ffmpeg',['-hide_banner','-loglevel','error','-y','-f','image2pipe','-framerate','30','-vcodec','mjpeg','-i','pipe:0','-an',
    '-c:v','libx264','-threads','3','-crf',close?'13':sheet?'15':'16','-preset','fast','-pix_fmt','yuv420p','-movflags','+faststart',out+'/dynamic.mp4'],{stdio:['pipe','ignore','inherit']})
  const done=once(ffmpeg,'close')
  try{
    for(let i=0;i<count;i++){
      const bytes=Buffer.from(await page.evaluate(i=>movieFrame(i),i),'base64')
      if(!(i%15))writeFileSync(out+'/frame-'+i+'.jpg',bytes)
      if(!ffmpeg.stdin.write(bytes))await once(ffmpeg.stdin,'drain')
    }
  }finally{
    ffmpeg.stdin.end()
    await page.evaluate(()=>closeMovie())
  }
  const [status]=await done
  assert.equal(status,0)
  if(sheet){
    const centers=await page.evaluate(()=>window.shotCenters)
    assert.equal(centers.length,count)
    writeFileSync(out+'/centers.json',JSON.stringify(centers))
  }
  return {frames:count,size,fps:30}
}
export async function capture(page,out){
  const metrics=[]
  if(process.env.RENDER)for(const span of [1.95,.68]){
    for(const paired of [false,true]){
      metrics.push(await measure(page,span,paired))
      writeFileSync(out+'/performance.json',JSON.stringify(metrics,null,2))
    }
  }
  const movie=process.env.VIDEO?await video(page,out):null
  return {metrics:metrics.map(({data,...sample})=>sample),movie}
}
