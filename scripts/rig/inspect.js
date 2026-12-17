import {enableFullSkin} from '../../src/rig/influences.js'
// Standalone GLB readback. No editor, DNA or local skinning code linked.
import * as T from 'three'
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'
import {OrbitControls} from 'three/addons/controls/OrbitControls.js'
import {RoomEnvironment} from 'three/addons/environments/RoomEnvironment.js'
const $=id=>document.getElementById(id)
const renderer=new T.WebGLRenderer({antialias:true,alpha:true,preserveDrawingBuffer:true})
const scene=new T.Scene(),camera=new T.PerspectiveCamera(28,1,.005,50)
const controls=new OrbitControls(camera,renderer.domElement)
const hemi=new T.HemisphereLight(0xfffafa,0xa1aec9,.55)
const env=new T.PMREMGenerator(renderer),room=new RoomEnvironment()
scene.environment=env.fromScene(room,.03).texture
room.dispose();env.dispose()
scene.environmentIntensity=.65
renderer.toneMapping=T.ACESFilmicToneMapping;renderer.toneMappingExposure=1.1
const key=new T.DirectionalLight(0xffebdd,1.85),back=new T.DirectionalLight(0xbdd5ff,1.4)
key.position.set(1.25,2,2);back.position.set(-2,3,-3)
scene.add(hemi,key,back)
document.body.prepend(renderer.domElement)
let parsed,mixer,clip,action,body,playing=false,time=0,clock
function resize(){
  camera.aspect=innerWidth/innerHeight
  camera.updateProjectionMatrix()
  renderer.setPixelRatio(Math.min(2,devicePixelRatio))
  renderer.setSize(innerWidth,innerHeight)
}
function focus(scope){
  if(!body)return
  const pos=body.geometry.attributes.position
  const box=new T.Box3().setFromBufferAttribute(pos),size=box.getSize(new T.Vector3()),t=box.getCenter(new T.Vector3())
  const eyes=parsed.scene.getObjectByName('FACIAL_C_FacialRoot')||parsed.scene.getObjectByName('head')
  if(scope!=='full'&&eyes){
    t.y=box.max.y-(scope==='face'?.119:.171)
    t.z=box.max.z-.1
  }
  t.y-=scope==='full'?.058:.005
  controls.target.copy(t)
  camera.position.copy(t);camera.position.z+=scope==='full'?size.y*2.5:scope==='face'?.7:.31
  controls.update()
}
function draw(){
  controls.update()
  renderer.render(scene,camera)
  $('time').textContent=time.toFixed(2)+' s'
  $('frame').value=time
}
function apply(v){
  time=clip?Math.max(0,Math.min(clip.duration,v)):0
  if(action){
    action.paused=false
    mixer.setTime(time)
    parsed.scene.updateMatrixWorld(true)
  }
  draw()
}
function play(on){
  playing=!!on&&!!clip
  $('play').textContent=playing?'Pause':'Play'
  if(playing){clock=performance.now();requestAnimationFrame(next)}
}
function next(now){
  if(!playing)return
  apply((time+Math.min(.06,(now-clock)*.001))%clip.duration)
  clock=now;requestAnimationFrame(next)
}
function choose(id){
  play(false)
  mixer.stopAllAction()
  clip=parsed.animations.find(t=>t.name===id)
  $('clip').value=clip?.name||''
  $('frame').max=clip?.duration||1
  $('frame').disabled=$('play').disabled=!clip
  action=clip?mixer.clipAction(clip):null
  if(action){action.clampWhenFinished=true;action.setLoop(T.LoopOnce,1).play()}
  apply(0)
}
async function load(input){
  $('readout').textContent='Reading local GLB…'
  try{
    const loader=new GLTFLoader()
    const next=await loader.parseAsync(input,'')
    if(parsed){
      play(false)
      parsed.scene.removeFromParent()
      parsed.scene.traverse(o=>{
        if(!o.isMesh)return
        o.geometry.dispose();o.material.dispose();o.skeleton?.dispose()
        for(const item of Object.values(o.material))if(item?.isTexture)item.dispose()
      })
    }
    parsed=next
    enableFullSkin(parsed.scene)
    scene.add(parsed.scene)
    body=parsed.scene.getObjectByName('Fitted_body')||parsed.scene.getObjectByName('Fitted body')
    if(!body)throw Error('Choose a Humanoit animation rig.')
    mixer=new T.AnimationMixer(parsed.scene)
    $('clip').replaceChildren(new Option('Bind pose',''),...parsed.animations.map(c=>new Option(c.name,c.name)))
    $('readout').textContent=body.skeleton.bones.length.toLocaleString('en-US')+' joints   ·   '+(body.morphTargetInfluences?.length||0)+' shapes   ·   '+parsed.animations.length+' clips'
    focus($('crop').value)
    choose('')
    window.review={parsed,body,renderer,scene,camera,mixer,apply,focus,choose,draw}
  }catch(e){$('readout').textContent=e.message;throw e}
}
resize()
addEventListener('resize',()=>{resize();draw()})
controls.addEventListener('change',()=>renderer.render(scene,camera))
$('open').onclick=()=>$('file').click()
$('file').onchange=async e=>load(await e.target.files[0].arrayBuffer())
$('play').onclick=()=>play(!playing)
$('crop').onchange=e=>{focus(e.target.value);draw()}
$('clip').onchange=e=>choose(e.target.value)
$('frame').oninput=e=>{play(false);apply(+e.target.value)}
const params=new URLSearchParams(location.search)
const source=params.get('model')
if(source&&/^[a-zA-Z0-9_.-]+\.glb$/.test(source)){
  const r=await fetch('/output/rig/'+source)
  if(!r.ok)throw Error('GLB unavailable')
  await load(await r.arrayBuffer())
  $('crop').value=['full','face','mouth'].includes(params.get('view'))?params.get('view'):'full'
  focus($('crop').value)
  choose(params.get('clip'))
  apply(Number(params.get('t'))||0)
  if(params.has('play'))play(true)
}
