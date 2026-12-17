import './style.css'
import {getEngine,project,calculate} from './app/models.js'
import {createStage} from './studio/stage.js'
const root=document.querySelector('#app')
root.innerHTML='<div id="stage" style="grid-row:1/-1;grid-column:1/-1"><div id="view"></div></div>'
const engine=new URLSearchParams(location.search).get('engine')||'epic'
const b=await getEngine(engine)
const v=await createStage(document.querySelector('#view'),b)
function show(key,opts={},look={}) {
 const s={...project(key,engine),...opts}
 Object.assign(s.look,look)
 const body=opts.rawFit?b.evaluate(s.targets,s.pose,{detail:s.detail,angles:s.angles}):calculate(b,s)
 v.update(body,s.look,true)
 return body
}
const body=show()
window.review={b,v,body,show}
