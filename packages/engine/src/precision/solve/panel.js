import './panel.css'
import {h,button,div,span,attr,download} from '../../app/ui.js'
import {anchors} from './surface.js'

export function fitDialog(file,doc,direct,apply){
  if(!file.size||file.size>320e6)throw Error('Choose a head mesh under 320 MB.')
  const worker=new Worker(new URL('./worker.js',import.meta.url),{type:'module',name:'Fit facial sliders'})
  const dialog=h('dialog','shape-fit')
  const close=()=>dialog.close()
  dialog.onclose=()=>{worker.terminate();dialog.remove()}
  const status=attr(div('fit-status','Opening mesh…'),{'aria-live':'polite'})
  const body=div('fit-body'),actions=div('actions'),cancel=button('Cancel',close)
  const footer=(...buttons)=>actions.replaceChildren(cancel,...buttons)
  footer()
  dialog.append(h('strong','','Fit to 3D surface'),status,body,actions)
  document.body.append(dialog);dialog.showModal()
  const canvas=attr(h('canvas'),{width:900,height:900,'aria-label':'Mark facial landmarks on the mesh'})
  const ctx=canvas.getContext('2d')
  let marks={},rgba
  const bite=attr(h('input'),{type:'checkbox'})
  const option=h('label','fit-option',bite,'Allow jaw and dental changes')
  function mark(){
    const k=Object.keys(marks).length
    status.textContent=k<anchors.length?'Mark '+(k+1)+' of 7 · '+anchors[k][1]:'Seven marks ready · Check their positions'
    ctx.putImageData(new ImageData(rgba,900,900),0,0)
    for(const [x,y] of Object.values(marks)){
      ctx.fillStyle='#ffce58';ctx.strokeStyle='#35200d';ctx.lineWidth=2
      ctx.beginPath();ctx.arc(x,y,6,0,Math.PI*2);ctx.fill();ctx.stroke()
    }
    const back=button('Undo mark',()=>{delete marks[anchors[k-1][0]];mark()})
    back.disabled=!k
    const turn=button('Turn 90°',()=>{body.replaceChildren();footer();worker.postMessage({turn:90})})
    const solve=button('Fit sliders',()=>{
      body.replaceChildren(div('hint','Fitting the current expression. Only shape controls will change.'))
      footer()
      worker.postMessage({points:marks,doc,direct,fitBite:bite.checked})
    },'ScanFace','primary')
    solve.disabled=k!==7
    footer(turn,back,solve)
  }
  canvas.onclick=e=>{
    const next=anchors[Object.keys(marks).length]
    if(!next)return
    const rect=canvas.getBoundingClientRect()
    marks[next[0]]=[Math.floor((e.clientX-rect.left)*900/rect.width),Math.floor((e.clientY-rect.top)*900/rect.height)]
    mark()
  }
  function fail(message){
    status.textContent=message;footer();body.replaceChildren()
    worker.terminate()
  }
  worker.onerror=e=>fail(e.message||'Could not open the fitting worker.')
  worker.onmessage=({data})=>{
    if(data.error)return fail(data.error)
    if(data.message)status.textContent=data.message
    if(data.rgba){
      rgba=data.rgba;marks={}
      body.replaceChildren(canvas,div('hint','Use a front-facing head. Mark the corners from screen left to right. Hair or hands over the face can affect the fit.'))
      body.append(option,div('hint','Uses only editable sliders. Point edits stay unchanged. Inspect the bite and smile after fitting.'))
      mark()
    }
    if(data.entry){
      const {iteration,validation}=data.entry
      status.textContent='Step '+iteration+' of 12 · '+validation.All.mean.toFixed(2)+' mm on reserved points'
    }
    if(data.fit){
      worker.terminate()
      const {head,report}=data.fit,a=report.history[0].validation,b=report.history.at(-1).validation
      status.textContent=a.All.mean.toFixed(2)+' → '+b.All.mean.toFixed(2)+' mm · '+b.All.n+' reserved points'
      body.replaceChildren(div('hint','Average distance to the aligned surface. Alignment error at the seven marks was '+data.rms.toFixed(2)+' mm.'))
      for(const [name,{mean}] of Object.entries(b))if(name!=='All'){
        body.append(div('metric',name,span('',a[name].mean.toFixed(2)+' → '+mean.toFixed(2)+' mm')))
      }
      body.append(div('hint',report.controls+' variables · '+report.history.at(-1).normalWarnings+' of '+report.samples+' samples have uncertain surface direction.'))
      if(report.limits.length)body.append(div('hint','At limit · '+report.limits.join(', ')))
      const accept=button('Apply fit',()=>{apply(head);close()},'Check','primary')
      accept.disabled=report.history.length===1
      footer(button('Report',()=>{
        download(JSON.stringify({alignmentRms:data.rms,marks,...report},null,2),'surface-fit.json','application/json')
      }),accept)
    }
  }
  worker.postMessage({file,base:new URL(import.meta.env.BASE_URL,document.baseURI).href})
}
