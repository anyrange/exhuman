import * as T from 'three'
import {OrbitControls} from 'three/addons/controls/OrbitControls.js'
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'
import {clone} from 'three/addons/utils/SkeletonUtils.js'
import {unzipSync} from 'fflate'
import {loadPortrait} from '../../src/hair-studio/locks/portrait-viewer.js'

const el=id=>document.getElementById(id)
const compact=['near','mid','crowd'],full=['portrait',...compact],MB=1024*1024
let levels=compact
const decoder=new TextDecoder('utf-8',{fatal:true})
const valid=(ok,msg='Invalid Humanoit game ZIP')=>{if(!ok)throw Error(msg)}
const integer=(n,min,max)=>Number.isInteger(n)&&n>=min&&n<=max
function json(bytes){
  return JSON.parse(decoder.decode(bytes),(key,value)=>{
    valid(!['uri','__proto__','constructor','prototype','sparse','extras'].includes(key),'Only self-contained game GLBs are supported.')
    if(key==='extensions')valid(Object.keys(value).every(k=>k==='KHR_materials_anisotropy'))
    valid(typeof value!=='number'||Number.isFinite(value))
    return value
  })
}

// Restrict to the exporter layout before passing a single asset to GLTFLoader.
// Every texture is a dimension-bounded PNG inside the one local BIN chunk.
function checkGlb(bytes,level,clip){
  const v=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength),u=i=>v.getUint32(i,true)
  valid(bytes.length===level.bytes&&u(0)===0x46546c67&&u(4)===2&&u(8)===bytes.length)
  const end=20+u(12),bin=end+8
  valid(u(16)===0x4e4f534a&&end<MB&&bin<bytes.length&&u(end+4)===0x004e4942&&u(end)===bytes.length-bin)
  const g=json(bytes.subarray(20,end)),skinned=level.id!=='crowd',portrait=level.id==='portrait'
  valid(g.asset.generator==='Humanoit Hair Studio'&&g.asset.version==='2.0'&&g.buffers.length===1&&
    g.buffers[0].byteLength===u(end)&&g.scenes.length===1&&g.meshes.length===1&&g.scene===0&&
    !g.extensionsRequired&&!g.cameras&&
    (((!skinned||portrait)&&g.extensionsUsed===undefined)||g.extensionsUsed?.join(',')==='KHR_materials_anisotropy')&&
    g.accessors.length<=96&&g.bufferViews.length<=100)
  valid(g.materials.length===level.primitives&&g.textures.length===level.textures&&g.images.length===level.textures)
  valid(g.nodes.length===(skinned?level.animatedJoints+2:1)&&g.nodes[0].mesh===0&&
    g.scenes[0].nodes.join(',')===(skinned?'0,1':'0'))
  const seen=new Set([0,1])
  for(const [i,node] of g.nodes.entries()){
    valid(!i||node.mesh===undefined)
    valid(typeof node.name==='string'&&/^[A-Za-z0-9_]{1,50}$/.test(node.name))
    for(const child of node.children??[]){
      valid(i>0&&integer(child,i+1,g.nodes.length-1)&&!seen.has(child))
      seen.add(child)
    }
  }
  valid(!skinned||seen.size===g.nodes.length)
  let total=0
  for(const view of g.bufferViews){
    valid(view.buffer===0&&!view.byteStride&&integer(view.byteOffset,0,u(end))&&integer(view.byteLength,1,u(end)-view.byteOffset))
    total+=view.byteLength
  }
  valid(total<=u(end))
  for(const a of g.accessors){
    const width=({SCALAR:1,VEC2:2,VEC3:3,VEC4:4,MAT4:16})[a.type],size=({5121:1,5123:2,5126:4})[a.componentType]
    const limit=portrait?(a.type==='SCALAR'&&a.componentType===5123?270000:64000):50000
    valid(integer(a.bufferView,0,g.bufferViews.length-1)&&!a.byteOffset&&integer(a.count,1,limit)&&
      a.count*width*size===g.bufferViews[a.bufferView].byteLength)
  }
  for(const im of g.images){
    const b=g.bufferViews[im.bufferView],offset=bin+b.byteOffset
    valid(im.mimeType==='image/png'&&b.byteLength>=57&&v.getUint32(offset)===0x89504e47&&v.getUint32(offset+4)===0x0d0a1a0a&&
      v.getUint32(offset+12)===0x49484452&&(portrait?[128,256,512,1024,2048]:[128,256,512,1024]).includes(v.getUint32(offset+16))&&
      v.getUint32(offset+16)===v.getUint32(offset+20))
    // Our exporter writes just IHDR, IDAT and IEND, without profiles or animation.
    valid(v.getUint32(offset+8)===13&&v.getUint8(offset+24)===8&&[0,4,6].includes(v.getUint8(offset+25))&&
      v.getUint32(offset+37)===0x49444154&&v.getUint32(offset+33)===b.byteLength-57&&
      v.getUint32(offset+b.byteLength-8)===0x49454e44)
  }
  const primitives=g.meshes[0].primitives
  valid(primitives.length===level.primitives)
  const types={POSITION:['VEC3',5126],NORMAL:['VEC3',5126],TANGENT:['VEC4',5126],TEXCOORD_0:['VEC2',5126],
    COLOR_0:['VEC4',5121],JOINTS_0:['VEC4',5121],WEIGHTS_0:['VEC4',5121]}
  let vertices=0,indices=0
  for(const p of primitives){
    const count=g.accessors[p.attributes.POSITION].count
    // Older packages also encoded an anisotropic volume. Its tangents
    // are only needed when that material declares directional highlights.
    const material=g.materials[p.material],aniso=material.extensions?.KHR_materials_anisotropy
    const attr=['POSITION','NORMAL','COLOR_0']
    if(!portrait||material.pbrMetallicRoughness?.baseColorTexture||aniso?.anisotropyTexture||
      Object.hasOwn(p.attributes,'TEXCOORD_0'))attr.push('TEXCOORD_0')
    if(skinned)attr.push('JOINTS_0','WEIGHTS_0')
    if(aniso||portrait&&Object.hasOwn(p.attributes,'TANGENT'))attr.push('TANGENT')
    valid(!p.targets&&p.mode===undefined&&Object.keys(p.attributes).length===attr.length&&attr.every(key=>{
      const a=g.accessors[p.attributes[key]]
      return a?.count===count&&a.type===types[key][0]&&a.componentType===types[key][1]
    }))
    const index=g.accessors[p.indices],view=g.bufferViews[index.bufferView]
    valid(index.type==='SCALAR'&&index.componentType===5123&&index.count%3===0&&
      count<=level.vertices-vertices&&index.count<=level.triangles*3-indices)
    for(let j=0;j<index.count;j++)valid(v.getUint16(bin+view.byteOffset+2*j,true)<count)
    vertices+=count
    indices+=index.count
  }
  valid(vertices===level.vertices&&indices===level.triangles*3)
  if(skinned){
    valid(g.animations.length===1&&g.skins.length===1&&g.skins[0].joints.length===level.animatedJoints+1&&g.nodes[0].skin===0)
    const skin=g.skins[0],inverse=g.accessors[skin.inverseBindMatrices]
    valid(skin.skeleton===1&&skin.joints.every((j,i)=>j===i+1)&&inverse.type==='MAT4'&&
      inverse.componentType===5126&&inverse.count===skin.joints.length)
    const anim=g.animations[0]
    valid(anim.name===clip.name&&anim.channels.length===level.animatedJoints*2&&anim.samplers.length===anim.channels.length)
    for(const c of anim.channels){
      const s=anim.samplers[c.sampler]
      const a=g.accessors[s.input],b=g.accessors[s.output]
      valid(integer(c.target.node,2,g.nodes.length-1)&&['translation','rotation'].includes(c.target.path)&&
        s.interpolation==='LINEAR'&&a.count===clip.frames&&b.count===clip.frames&&
        a.type==='SCALAR'&&a.componentType===5126&&b.componentType===5126&&b.type===(c.target.path==='rotation'?'VEC4':'VEC3'))
    }
  }else valid(!g.skins&&!g.animations)
}
async function readPackage(file){
  valid(file&&file.size<=64*MB&&/\.zip$/i.test(file.name),'Choose a game ZIP up to 64 MiB.')
  // Companion code is for export consumers only. The lab runs our own
  // bundled player and never interprets scripts or shader text in a ZIP.
  const optional=['Portrait.txt','portrait.glsl','portrait.hlsl','portrait-player.js']
  const limits=new Map([['README.txt',65536],['manifest.json',65536],...compact.map(id=>[id+'.glb',16*MB]),
    ['portrait.glb',24*MB],['portrait.bin',64*MB],...optional.map(id=>[id,id.endsWith('.js')?384*1024:128*1024])])
  const files=unzipSync(new Uint8Array(await file.arrayBuffer()),{filter:({name,originalSize,size,compression})=>{
    const limit=limits.get(name)
    valid(limits.delete(name),'Unexpected or duplicate ZIP entry.')
    valid([0,8].includes(compression)&&integer(originalSize,1,limit)&&integer(size,1,limit),'Invalid ZIP entry size.')
    return !optional.includes(name)
  }})
  valid(files['README.txt']&&files['manifest.json'],'Choose a ZIP from Hair Studio’s game export.')
  const manifest=json(files['manifest.json']),{motion,levels:lods}=manifest
  const extended=manifest.version===2,expected=extended?full:compact,packet=files['portrait.bin']
  valid(extended||manifest.version===1&&file.size<=32*MB&&!files['portrait.glb']&&!packet&&optional.every(id=>limits.has(id)))
  if(packet)valid(manifest.portrait?.bytes===packet.length,'Portrait packet size mismatch.')
  else valid(!manifest.portrait?.bytes,'Missing portrait packet.')
  valid(manifest.units==='metres'&&manifest.up==='+Y'&&manifest.forward==='+Z'&&
    typeof manifest.name==='string'&&Array.isArray(lods)&&lods.length===expected.length&&integer(motion.frames,2,30001)&&
    typeof motion.name==='string'&&typeof motion.loop==='boolean'&&typeof motion.sample==='boolean'&&
    Number.isFinite(motion.fps)&&Number.isFinite(motion.duration)&&motion.duration>0&&
    motion.fps>0&&motion.fps<=1000&&Math.abs(motion.duration-(motion.frames-1)/motion.fps)<1e-5)
  for(const [i,l] of lods.entries()){
    valid(l.id===expected[i]&&l.file===l.id+'.glb'&&files[l.file]&&integer(l.minHeadPixels,0,4096)&&
      (i===0||lods[i-1].minHeadPixels>l.minHeadPixels))
    if(l.id==='portrait')valid(integer(l.vertices,1,64000)&&integer(l.triangles,1,90000)&&
      integer(l.primitives,1,3)&&integer(l.animatedJoints,1,32)&&integer(l.textures,1,4))
    else{
      const rigid=l.id==='crowd'
      valid(integer(l.vertices,1,[3000,1500,500][compact.indexOf(l.id)])&&integer(l.triangles,1,12000)&&
        l.primitives===(rigid?1:2)&&integer(l.animatedJoints,rigid?0:1,rigid?0:24)&&l.textures===(rigid?1:3))
    }
    checkGlb(files[l.file],l,motion)
  }
  valid(lods.at(-1).minHeadPixels===0)
  const manager=new T.LoadingManager().setURLModifier(url=>{
    valid(url.startsWith('blob:'),'External resources are not allowed.')
    return url
  })
  const loader=new GLTFLoader(manager),assets=[]
  try{
    for(const l of lods){
      const bytes=files[l.file]
      const model=await loader.parseAsync(bytes.slice().buffer,'')
      assets.push(model)
      if(l.animatedJoints)valid(Math.abs(model.animations[0].duration-motion.duration)<.001,'Clip timing mismatch.')
    }
    return {manifest,assets,levels:expected,portrait:packet?await loadPortrait(packet,manifest):null}
  }catch(e){release(assets);throw e}
}
function release(assets){
  for(const asset of assets)asset.scene.traverse(o=>{
    if(!o.isMesh)return
    o.geometry.dispose()
    for(const t of Object.values(o.material))if(t?.isTexture){t.source.data?.close?.();t.dispose()}
    o.material.dispose()
    o.skeleton?.dispose()
  })
}

const canvas=el('view'),renderer=new T.WebGLRenderer({canvas,antialias:true,alpha:true,powerPreference:'high-performance'})
const gl=renderer.getContext(),timer=gl.getExtension('EXT_disjoint_timer_query_webgl2')
el('timer').textContent=timer?'GPU timer available. Disjoint readings are discarded.':'GPU timer unavailable. Frame and CPU times are still measured.'
const scene=new T.Scene(),camera=new T.PerspectiveCamera(31,16/9,.015,100),orbit=new OrbitControls(camera,canvas)
orbit.minDistance=.27;orbit.maxDistance=12;orbit.enablePan=false
scene.add(new T.HemisphereLight(0xfff7ee,0xb8aeaf,1.35))
for(const [x,y,z,color,power] of [[3,4,5,0xffefe3,2.1],[-4,2,-3,0xffe1c7,2.8],[-3,1,3,0xe1edff,.85]]){
  const light=new T.DirectionalLight(color,power)
  light.position.set(x,y,z);scene.add(light)
}
// A low-cost display bust, independent of any saved character.
const profile=[[0,-.31],[.134,-.31],[.148,-.302],[.174,-.274],[.161,-.244],[.116,-.217],[.057,-.194],[.048,-.172],[.05,-.124],
  [.06,-.101],[.078,-.069],[.085,-.014],[.084,.02],[.078,.055],[.06,.082],[.032,.101],[0,.106]]
const clay=new T.LatheGeometry(profile.map(([x,y])=>new T.Vector2(x,y)),36)
const xyz=clay.attributes.position
for(let i=0;i<xyz.count;i++){
  const y=xyz.getY(i),z=xyz.getZ(i)
  const jaw=Math.max(0,1-Math.abs(y+.108)/.054)
  xyz.setZ(i,(y<-.194?.51:1.14)*z+jaw*.041)
}
// Include the longest LOD in every layout so a detail change cannot
// recenter the shot. Use the exporter’s head-local bind positions.
function framing(assets){
  const bounds=new T.Box3(new T.Vector3(-.174,-.31,-.10),new T.Vector3(.174,.106,.10))
  const box=new T.Box3()
  for(const asset of assets)asset.scene.traverse(o=>{
    if(o.isMesh)bounds.union(box.setFromBufferAttribute(o.geometry.attributes.position))
  })
  const {min,max}=bounds
  const base=Math.max(-.48,min.y)
  for(let i=0;i<xyz.count;i++){
    const row=i%profile.length
    if(row<3)xyz.setY(i,base+(row===2?.008:0))
  }
  xyz.needsUpdate=true
  clay.computeVertexNormals()
  // LatheGeometry duplicates the line where the two sides meet.
  const normals=clay.attributes.normal,a=new T.Vector3(),b=new T.Vector3()
  for(let i=0;i<profile.length;i++){
    const j=xyz.count-profile.length+i
    a.fromBufferAttribute(normals,i).add(b.fromBufferAttribute(normals,j)).normalize()
    normals.setXYZ(i,a.x,a.y,a.z);normals.setXYZ(j,a.x,a.y,a.z)
  }
  const radius=Math.max(-min.x,max.x,-min.z,max.z)
  return {center:(max.y+min.y)*.5,width:2*radius+.055,height:max.y-min.y+.055,radius}
}
const mannequin=new T.InstancedMesh(clay,new T.MeshStandardMaterial({color:0x918780,roughness:.84}),12)
mannequin.frustumCulled=false
scene.add(mannequin)
const world=new T.Object3D(),p=new T.Vector3()
let active,crowd,actors=[],time=0,turn=0,playing=true,busy=false,aborted=false,draws=0,tris=0,px=0
let selection=[0,0,0],layout=framing([]),holdNear=false,toggleNear=false
const clip=()=>active?.manifest.motion
function detach(){
  for(const actor of actors){
    actor.native?.root.removeFromParent()
    actor.native?.dispose()
    for(const m of actor.models){
      m.root.removeFromParent()
      m.root.traverse(o=>o.skeleton?.dispose())
    }
  }
  actors=[]
}
function arrange(){
  detach()
  const n=+el('count').value,cols=n===12?4:n===4?2:1,rows=n/cols
  for(let i=0;i<n;i++){
    const pos=new T.Vector3((i%cols-(cols-1)/2)*layout.width,((rows-1)/2-Math.floor(i/cols))*layout.height,0)
    const models=active?active.assets.slice(0,-1).map(({scene:source,animations})=>{
      const root=clone(source),mixer=new T.AnimationMixer(root)
      mixer.clipAction(animations[0]).play()
      root.traverse(o=>{if(o.isMesh)o.frustumCulled=false})
      return {root,mixer,end:animations[0].duration*(1-1e-9)}
    }):[]
    actors.push({pos,models,level:-1})
  }
  mannequin.count=n
  el('head').disabled=el('crown').disabled=n!==1
  fit(n===1&&levels===full?'head':'cut')
}
function fit(shot='cut'){
  const {center,width,height,radius}=layout
  const cols=actors.length===12?4:actors.length===4?2:1
  const span=Math.max(width*cols/camera.aspect,height*actors.length/cols)
  const target=shot==='head'?-.038:shot==='crown'?.064:center
  const distance=shot==='head'?.8:shot==='crown'?.445:radius+span/(2*Math.tan(camera.fov*Math.PI/360))
  const yaw=shot==='cut'?0:.54,tilt=shot==='crown'?.61:shot==='head'?.07:0
  orbit.target.set(0,target,0)
  camera.position.setFromSphericalCoords(distance,Math.PI/2-tilt,yaw).add(orbit.target)
  orbit.update()
  turn=0
  for(const actor of actors)actor.level=-1
}
function resize(){
  const fixed=el('size').value==='720',scale=window.devicePixelRatio||1
  const w=fixed?1280:Math.round(canvas.clientWidth*scale),h=fixed?720:Math.round(canvas.clientHeight*scale)
  renderer.setSize(w,h,false)
  camera.aspect=w/h;camera.updateProjectionMatrix()
  el('resolution').textContent=w+' × '+h
}
function choose(previous,diameter){
  const option=el('level').value
  if(option!=='auto')return levels.indexOf(option)
  const lods=active.manifest.levels
  for(let i=0;i<lods.length-1;i++){
    const margin=previous<0?1:previous>i?1.08:.92
    if(diameter>=lods[i].minHeadPixels*margin)return i
  }
  return lods.length-1
}
function draw(on,seconds,angle){
  camera.updateMatrixWorld()
  const projected=.1*canvas.height*camera.projectionMatrix.elements[5]
  selection.fill(0)
  let k=0
  mannequin.visible=el('body').checked
  const native=!!active?.portrait&&el('player').value==='native'
  for(const [i,actor] of actors.entries()){
    const {pos,models}=actor
    world.position.copy(pos)
    world.rotation.y=angle;world.updateMatrix()
    if(mannequin.visible)mannequin.setMatrixAt(i,world.matrix)
    const diameter=projected/Math.max(.01,-p.copy(pos).applyMatrix4(camera.matrixWorldInverse).z)
    if(!i)px=Math.round(diameter)
    if(!active)continue
    actor.level=choose(actor.level,diameter)
    const level=!busy&&(holdNear||toggleNear)?levels.indexOf('near'):actor.level
    const baked=on&&level===0&&native
    if(on)selection[level]++
    if(baked){
      const player=actor.native??=active.portrait.create()
      if(!player.root.parent)scene.add(player.root)
      player.root.position.copy(pos);player.root.rotation.y=angle
      player.setTime(seconds)
    }else actor.native?.root.removeFromParent()
    for(const [j,{root,mixer,end}] of models.entries()){
      if(!on||baked||level!==j){root.removeFromParent();continue}
      if(!root.parent)scene.add(root)
      root.position.copy(pos);root.rotation.y=angle
      mixer.setTime(Math.min(end,seconds))
    }
    if(on&&level===levels.length-1)crowd.setMatrixAt(k++,world.matrix)
  }
  mannequin.instanceMatrix.needsUpdate=true
  if(crowd){
    crowd.visible=!!k;crowd.count=k
    if(k)crowd.instanceMatrix.needsUpdate=true
  }
  renderer.render(scene,camera)
  draws=renderer.info.render.calls;tris=renderer.info.render.triangles
  if(active&&!busy){
    const label=selection.map((n,i)=>n?n+' '+levels[i]:null).filter(Boolean).join(' · ')||'Hair hidden'
    const caption=label+(native&&selection[0]?' · Baked':'')
    if(el('lod').textContent!==caption)el('lod').textContent=caption
  }
}
function updateStats(avg){
  el('fps').textContent=avg?(1000/avg).toFixed(1):'—'
  el('frame').textContent=avg?avg.toFixed(2):'—'
  el('calls').textContent=draws
  el('tris').textContent=tris.toLocaleString()
  el('pixels').textContent=px
}
let last=performance.now(),before=last,ticks=0,lastClock=-1
function animate(now){
  const dt=Math.min(.1,(now-last)/1000)
  last=now
  if(busy)return
  if(active&&playing){
    time+=dt
    if(time>=clip().duration){
      if(clip().loop)time%=clip().duration
      else{time=clip().duration;pause()}
    }
  }
  if(el('spin').checked)turn+=dt*.65
  draw(el('hair').checked,time,turn)
  if(lastClock!==time){
    lastClock=time
    el('time').value=time
    el('clock').textContent=time.toFixed(2)+' s'
  }
  ticks++
  if(now-before>350){updateStats((now-before)/ticks);ticks=0;before=now}
}
function pause(){playing=false;el('play').textContent='Play'}
function play(){
  if(time>=clip().duration)time=0
  playing=true;el('play').textContent='Pause'
}
el('play').onclick=()=>playing?pause():play()
el('time').oninput=e=>{pause();time=+e.target.value}
el('count').onchange=arrange
function compare(held,toggled){
  holdNear=held;toggleNear=toggled
  el('compare').setAttribute('aria-pressed',String(held||toggled))
}
el('compare').onclick=()=>compare(false,!toggleNear)
window.addEventListener('keydown',e=>{
  if(e.code==='KeyN'&&!e.altKey&&!e.ctrlKey&&!e.metaKey&&!busy&&levels===full){
    e.preventDefault()
    if(!e.repeat)compare(true,toggleNear)
  }
})
window.addEventListener('keyup',e=>{if(e.code==='KeyN')compare(false,toggleNear)})
window.addEventListener('blur',()=>compare(false,toggleNear))
el('level').onchange=()=>{compare(false,false);for(const actor of actors)actor.level=-1}
el('size').onchange=resize
el('reset').onclick=()=>fit()
el('head').onclick=()=>fit('head')
el('crown').onclick=()=>fit('crown')
new ResizeObserver(()=>{if(!busy)resize()}).observe(canvas)
function lock(value){
  busy=value
  el('file').disabled=el('settings').disabled=el('display').disabled=value
  el('playback').disabled=el('run').disabled=value||!active
  orbit.enabled=!value
}
function error(e){el('error').textContent=e.message||String(e)}
el('file').onchange=e=>openGame(e.target.files[0])
async function openGame(file){
  if(!file||busy)return
  el('file').value=''
  el('error').textContent=''
  lock(true);el('progress').textContent='Checking local package…'
  try{
    const result=await readPackage(file)
    detach()
    if(crowd){crowd.removeFromParent();crowd.dispose()}
    active?.portrait?.dispose()
    if(active)release(active.assets)
    active=result
    levels=active.levels
    selection=new Array(levels.length).fill(0)
    el('portrait').hidden=el('portrait').disabled=el('compare').hidden=levels!==full
    el('playerRow').hidden=!active.portrait
    el('player').value=active.portrait?'native':'glb'
    el('level').value='auto';el('count').value='1';el('hair').checked=true
    compare(false,false)
    el('results').hidden=true
    let mesh
    active.assets.at(-1).scene.traverse(o=>{if(o.isMesh)mesh=o})
    crowd=new T.InstancedMesh(mesh.geometry,mesh.material,12)
    crowd.frustumCulled=false
    scene.add(crowd)
    const {name,motion:m,levels:lods}=active.manifest
    el('title').textContent=name
    el('clip').textContent=m.name+' · '+(m.sample?'Sample':'Baked')+' · '+m.frames+' keys · '+m.fps+' Hz · '+(m.loop?'Loop':'Once')
    el('hint').textContent='Drag to orbit. Pinch or scroll to zoom.'+(levels===full?' Hold N to compare Near.':'')
    el('switches').textContent='Automatic switches at '+lods.slice(0,-1).map(l=>l.minHeadPixels).join(' / ')+' px. Crowd is rigid.'
    el('time').max=m.duration
    layout=framing(active.assets)
    time=turn=0;arrange();play()
  }catch(e){error(e)}
  finally{lock(false);el('progress').textContent=''}
}

const raf=()=>new Promise(resolve=>requestAnimationFrame(resolve))
function stats(values){
  if(!values.length)return null
  const sorted=values.slice().sort((a,b)=>a-b)
  const percentile=p=>+sorted[Math.ceil(sorted.length*p)-1].toFixed(4)
  return {p50:percentile(.5),p95:percentile(.95)}
}
function aggregate(samples,field){
  const rows=samples.filter(r=>Number.isFinite(r.on[field])&&Number.isFinite(r.off[field]))
  if(!rows.length)return null
  return {pairs:rows.length,on:stats(rows.map(r=>r.on[field])),off:stats(rows.map(r=>r.off[field])),
    delta:stats(rows.map(r=>r.on[field]-r.off[field]))}
}
let report
function show(result){
  const f=n=>n==null?'—':n.toFixed(3)
  el('results').hidden=false
  el('conditions').textContent=[result.name,result.level,result.characters+' characters',result.width+' × '+result.height,result.samples.length+' pairs',result.motion.name].join(' · ')
  el('rows').replaceChildren()
  for(const [title,x] of [['Frame',result.frameMs],['CPU submit',result.submitMs],['GPU',result.gpuMs]]){
    const tr=document.createElement('tr')
    for(const text of [title,...[x?.on.p50,x?.on.p95,x?.off.p50,x?.off.p95,x?.delta.p50].map(f)]){
      const td=document.createElement('td');td.textContent=text;tr.append(td)
    }
    el('rows').append(tr)
  }
  const {on,off}=result.samples[0]
  el('summary').textContent='Hair on / off · '+on.draws+' / '+off.draws+' calls · '+on.triangles.toLocaleString()+' / '+off.triangles.toLocaleString()+' triangles · '+result.timerStatus
}
function status(){
  return {ready:!!active&&!busy,name:active?.manifest.name,busy,error:el('error').textContent}
}
async function measure({pairs=60,count=+el('count').value,level=el('level').value}={}){
  valid(active&&!busy&&integer(pairs,2,300)&&[1,4,12].includes(count)&&['auto',...levels].includes(level),'Choose a valid package and test setup.')
  compare(false,false)
  if(+el('count').value!==count){el('count').value=count;arrange()}
  if(el('level').value!==level){el('level').value=level;el('level').onchange()}
  const m=clip(),spin=el('spin').checked,info=gl.getExtension('WEBGL_debug_renderer_info')
  const width=canvas.width,height=canvas.height,samples=[],queries=[]
  lock(true);aborted=false;el('stop').hidden=false;el('error').textContent=''
  el('curtain').hidden=false
  let disjoint=false
  const check=()=>{if(aborted||document.hidden||gl.isContextLost())throw Error('Measurement stopped. Keep the tab visible and retry.')}
  function collect(){
    if(!timer)return
    if(gl.getParameter(timer.GPU_DISJOINT_EXT))disjoint=true
    while(queries.length&&gl.getQueryParameter(queries[0].q,gl.QUERY_RESULT_AVAILABLE)){
      const {q,row}=queries.shift()
      row.gpu=gl.getQueryParameter(q,gl.QUERY_RESULT)/1e6
      gl.deleteQuery(q)
    }
  }
  try{
    el('progress').textContent='Warming shaders…'
    for(let i=0;i<12;i++){
      await raf();check()
      draw(!!(i%2),i*m.duration/12,turn)
    }
    if(timer)gl.getParameter(timer.GPU_DISJOINT_EXT)
    let tick=await raf()
    for(let i=0;i<pairs;i++){
      const sample={time:m.duration*i/pairs}
      // Alternate order to distribute refresh and thermal effects. Both
      // halves use the same instant of the exported animation and camera.
      for(const on of i%2?[false,true]:[true,false]){
        check();collect()
        const row=sample[on?'on':'off']={}
        const q=timer&&!disjoint&&queries.length<128&&gl.createQuery()
        if(q)gl.beginQuery(timer.TIME_ELAPSED_EXT,q)
        const t=performance.now()
        draw(on,sample.time,turn+(spin?2*Math.PI*i/pairs:0))
        row.submit=performance.now()-t
        if(q){gl.endQuery(timer.TIME_ELAPSED_EXT);queries.push({q,row})}
        row.draws=draws;row.triangles=tris
        if(on)sample.lod=selection.slice()
        const now=await raf()
        row.frame=now-tick;tick=now
      }
      samples.push(sample)
      if(i%6===0)el('progress').textContent='Measuring '+(i+1)+' / '+pairs+' pairs'
    }
    for(let i=0;queries.length&&i<30;i++){check();collect();if(queries.length)await raf()}
    if(disjoint)for(const pair of samples){delete pair.on.gpu;delete pair.off.gpu}
    const gpuMs=aggregate(samples,'gpu')
    const timerStatus=disjoint?'GPU disjoint, discarded':gpuMs?'GPU '+gpuMs.pairs+' valid pairs':'GPU timing unavailable'
    report={name:active.manifest.name,motion:m,characters:count,level,levels,portraitPlayer:el('player').value,width,height,headPixels:px,turntable:spin,
      devicePixelRatio:window.devicePixelRatio,mannequin:el('body').checked,msaa:gl.getParameter(gl.SAMPLES),
      camera:camera.position.toArray(),renderer:info?gl.getParameter(info.UNMASKED_RENDERER_WEBGL):null,
      environment:navigator.userAgent,measuredAt:new Date().toISOString(),timerStatus,
      frameMs:aggregate(samples,'frame'),submitMs:aggregate(samples,'submit'),gpuMs,samples}
    show(report)
    return report
  }finally{
    for(const {q} of queries)gl.deleteQuery(q)
    lock(false);resize();ticks=0;last=before=performance.now()
    el('curtain').hidden=el('stop').hidden=true;el('progress').textContent=''
  }
}
el('run').onclick=()=>measure().catch(error)
el('stop').onclick=()=>{aborted=true}
document.addEventListener('visibilitychange',()=>{if(document.hidden)aborted=true})
el('save').onclick=()=>{
  const a=document.createElement('a')
  a.download='hair-'+report.characters+'-'+report.level+'.json'
  a.href=URL.createObjectURL(new Blob([JSON.stringify(report,null,2)],{type:'application/json'}))
  a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000)
}
window.gameLab={measure,status}
arrange();resize();renderer.setAnimationLoop(animate)

// The optional offline version includes a sample ZIP. Check it through
// exactly the same validation and decoder as any user-selected package.
const embedded=el('game-example')
if(embedded){
  const payload=embedded.textContent.trim()
  embedded.remove()
  // Avoid expanding a large console packet into a JS array of numbers.
  let bytes
  if(Uint8Array.fromBase64)bytes=Uint8Array.fromBase64(payload)
  else{
    const raw=atob(payload)
    bytes=new Uint8Array(raw.length)
    for(let i=0;i<raw.length;i++)bytes[i]=raw.charCodeAt(i)
  }
  openGame(new File([bytes],'game.zip',{type:'application/zip'}))
}
