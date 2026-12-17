// All four renders occupy the same decoded video frame. A seek, pause or
// dropped video frame never shows different animation times on either side.
const centers=JSON.parse(document.getElementById('centers').textContent)
const el=id=>document.getElementById(id)
const video=el('movie'),screen=el('frame'),canvas=el('view'),ctx=canvas.getContext('2d',{alpha:false})
const width=960,height=1024,total=centers.length,fps=30
const names=['Editor','Console / PC','High detail','Mobile']
const descriptions=['',el('explain').textContent,
  'The GLB follows 32 joints. Look at the part and the way the two sections move over the collar.',
  'This was the original best game level. A filled interior and 87 contour strips keep it under 3,000 vertices.']
const clamp=(n,max)=>Math.min(max,Math.max(0,n))
let source=0,target=1,crop=0,divider=.5,frame=0,ready=false,thumbs=false
function paint(){
  if(!ready||video.readyState<2)return
  const scale=[1,2.22,1.65][crop],w=width/scale,h=height/scale
  const [cx,cy]=crop?centers[frame][crop-1]:[480,512]
  const x=clamp(cx-w/2,width-w),y=clamp(cy-h/2,height-h)
  const draw=tile=>ctx.drawImage(video,tile%2*width+x,(tile>>1)*height+y,w,h,0,0,width,height)
  draw(target)
  if(divider){
    ctx.save()
    ctx.beginPath();ctx.rect(0,0,Math.round(width*divider),height);ctx.clip()
    draw(source)
    ctx.restore()
  }
  if(!thumbs){
    for(const item of el('target').children){
      const tile=+item.dataset.index
      const t=item.querySelector('canvas').getContext('2d')
      t.drawImage(video,tile%2*width+centers[frame][0][0]-135,(tile>>1)*height+centers[frame][0][1]-167,270,270,0,0,160,160)
    }
    thumbs=true
  }
}
function showFrame(t){
  frame=clamp(Math.floor(t*fps+.001),total-1)
  if(!video.seeking){
    el('time').value=frame
    el('clock').textContent=(frame/fps).toFixed(2)+' / 5 s'
  }
  paint()
}
function tick(now,meta){
  showFrame(meta.mediaTime)
  video.requestVideoFrameCallback(tick)
}
if(video.requestVideoFrameCallback)video.requestVideoFrameCallback(tick)
else{
  const refresh=()=>{if(!video.paused)showFrame(video.currentTime);requestAnimationFrame(refresh)}
  refresh()
}
function play(){video.play().catch(()=>{if(video.error)el('error').textContent='The clip could not play. Open this file in Chrome or Safari.'})}
function start(){
  if(ready||video.readyState<2)return
  ready=true
  showFrame(video.currentTime)
  if(!matchMedia('(prefers-reduced-motion: reduce)').matches)play()
}
video.onloadeddata=start
video.oncanplay=start
video.onseeked=()=>showFrame(video.currentTime)
video.onerror=()=>{el('error').textContent='This browser could not decode the video. Try Chrome or Safari.'}
video.onplay=video.onpause=()=>{
  el('glyph').setAttribute('d',video.paused?'M3 1l11 7-11 7z':'M3 1h3.6v14H3zm6.4 0H13v14H9.4z')
  el('play').setAttribute('aria-label',video.paused?'Play':'Pause')
}
const seek=i=>{
  video.pause()
  const j=(i+total)%total
  el('time').value=j
  video.currentTime=(j+.1)/fps
}
el('play').onclick=()=>video.paused?play():video.pause()
el('time').oninput=e=>seek(+e.target.value)
el('back').onclick=()=>seek(+el('time').value-1)
el('next').onclick=()=>seek(+el('time').value+1)
el('rate').onclick=()=>{
  const half=video.playbackRate===1
  video.playbackRate=half ? .5 : 1
  el('rate').setAttribute('aria-pressed',String(half))
  el('rate').textContent=half?'½×':'1×'
}
function update(){
  for(const [id,choice] of [['target',target],['reference',source],['crop',crop]])
    for(const button of el(id).children)button.setAttribute('aria-pressed',String(+button.dataset.index===choice))
  el('explain').textContent=descriptions[target]
  el('left').textContent=source===3?'Original game':names[source]
  el('right').textContent=names[target]
  split(divider)
}
for(const id of ['target','reference','crop'])for(const button of el(id).children)button.onclick=()=>{
  const value=+button.dataset.index
  if(id==='crop')crop=value
  if(id==='target'){target=value;if(target===source)source=0}
  if(id==='reference'){source=value;if(target===source)target=1}
  update()
}
function split(value){
  divider=clamp(value,1)
  el('bar').style.left=divider*100+'%'
  screen.setAttribute('aria-valuenow',Math.round(divider*100))
  screen.setAttribute('aria-valuetext',Math.round(divider*100)+'% '+names[source]+' and '+Math.round((1-divider)*100)+'% '+names[target])
  el('left').hidden=divider<.22
  el('right').hidden=divider>.78
  paint()
}
function position(e){
  const box=screen.getBoundingClientRect()
  split((e.clientX-box.left)/box.width)
}
screen.onpointerdown=e=>{
  if(!e.isPrimary||e.button!==0)return
  screen.setPointerCapture(e.pointerId)
  position(e)
}
screen.onpointermove=e=>{if(screen.hasPointerCapture(e.pointerId))position(e)}
screen.ondblclick=()=>split(.5)
screen.onkeydown=e=>{
  const step=e.shiftKey ? .1 : .02
  const range={ArrowLeft:divider-step,ArrowDown:divider-step,ArrowRight:divider+step,ArrowUp:divider+step,Home:0,End:1}
  if(Object.hasOwn(range,e.key)){e.preventDefault();split(range[e.key])}
}
document.onkeydown=e=>{
  if(e.altKey||e.metaKey||e.ctrlKey||['BUTTON','INPUT','A'].includes(e.target.tagName))return
  if(e.code==='Space'){e.preventDefault();el('play').click()}
}
update()
start()
