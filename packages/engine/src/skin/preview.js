import {skinPanel,skinValues} from './panel.js'
import {cameraTools} from '../studio/view.js'

// Minimal Body Studio entry. Only update uniforms while dragging, and
// store skin alongside body parameters so project exports keep both.
export function previewSkin(stage,saved){
  const aside=document.querySelector('aside')
  let overrides=saved?skinValues(saved):{},tone
  const nav=document.createElement('nav')
  nav.className='sk-switch'
  nav.innerHTML='<button>Body</button><button>Skin</button>'
  const [body,skin]=nav.children
  const view=cameraTools(stage,document.querySelector('#view'))
  let panel
  function show(active){
    body.setAttribute('aria-pressed',!active)
    skin.setAttribute('aria-pressed',active)
    aside.classList.toggle('sk-active',active)
    if(active)view.focus('head','front',false)
    else if(panel){panel.clearView();view.stop();stage.frame()}
  }
  body.onclick=()=>show(false)
  skin.onclick=()=>show(true)
  aside.prepend(nav)
  function attach(){
    panel=skinPanel({
      stage,view,read:()=>stage.look,base:()=>tone,focus:id=>view.focus(id),
      change:(fn,phase)=>{
        fn(stage.look)
        overrides=skinValues(stage.look)
        stage.figure.surface.update(stage.look)
        stage.render()
        if(phase!=='drag'){
          const key='forma.preview.3'
          const state=JSON.parse(localStorage.getItem(key)||'{}')
          localStorage.setItem(key,JSON.stringify({...state,look:overrides}))
        }
      }
    })
    aside.append(panel.root)
    show(new URLSearchParams(location.search).get('panel')==='skin')
  }
  return {
    apply(look){tone=look.skin;return {...look,...overrides}},
    get values(){return overrides},
    refresh(){if(!panel)attach();else panel.refresh()},
    reset(){overrides={};panel.clearView()}
  }
}
