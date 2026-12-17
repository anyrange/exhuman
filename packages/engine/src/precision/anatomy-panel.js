import {anatomy} from '../head/anatomy.js'
import {regionalPresets} from './region-presets.js'
import {button,div,pressed,h,clamp} from '../app/ui.js'

let region='Overall',side='Both'
const sides=['left','right']
export function chooseRegion(name){
  if(name==='Dental'||Object.hasOwn(anatomy,name))region=name
}
export function anatomyPanel(panel,head,line,refresh,update,eyeTools,jawTools,dentalTools){
  const switcher=(items,active,select)=>{
    const bar=div('groups')
    for(const label of items)bar.append(pressed(button(label,()=>{select(label);refresh()}),label===active))
    panel.append(bar)
  }
  panel.append(h('h3','','Shape region'))
  switcher(['Overall','Dental',...Object.keys(anatomy)],region,v=>{region=v;panel.scrollTop=0;if(v==='Dental')dentalTools(true)})
  if(region==='Dental'){dentalTools();return true}
  if(region==='Overall')return false
  if(region==='Eyes')eyeTools(side)
  const jaw=region.endsWith(' jaw')
  if(jaw||region==='Skeleton'){jawTools();jawTools(true)}
  if(region==='Skeleton')panel.append(div('hint','Pivot and glide affect motion. Check jaw opening and side movement in Expression.'))
  const activeSides=paired=>paired||side==='Both'?sides:[side.toLowerCase()]
  panel.append(h('h3','','Subject’s side'))
  switcher(['Both','Left','Right'],side,v=>side=v)
  const read=(s,id)=>head.anatomy?.[s]?.[id]??0
  const set=(s,id,value)=>{
    head.anatomy??={}
    const map=head.anatomy[s]??={}
    if(value)map[id]=value
    else delete map[id]
  }
  const presets=div('groups')
  for(const [name,values] of Object.entries(regionalPresets[region])){
    const preset=button(name,()=>{
      for(const {id,paired} of anatomy[region])for(const s of activeSides(paired))set(s,id,values[id]??0)
      update()
    })
    preset.title='Replace '+region.toLowerCase()+' settings on '+(side==='Both'?'both sides':'the '+side.toLowerCase())
    presets.append(preset)
  }
  panel.append(h('h3','',region+' presets'),presets,h('h3','',jaw?'Structure':'Adjustments'))
  if(jaw)panel.append(div('hint','Structure moves the dental arches with the face. Use the contour sliders to adjust the surface separately.'))
  let contours=false
  for(const {id,label,structural,paired} of anatomy[region]){
    if(id==='hairStart')panel.append(h('h3','','Brow shape and thickness'))
    const active=activeSides(paired)
    if(jaw&&!structural&&!contours){panel.append(h('h3','','Contour'));contours=true}
    const mean=()=>active.reduce((sum,s)=>sum+read(s,id),0)/active.length
    // Keep the initial left-right difference when adjusting the pair.
    const gap=active.length===2?(read('left',id)-read('right',id))/2:0
    const limit=100-Math.abs(gap)
    const row=line(label,mean,v=>{
      for(const s of active)set(s,id,clamp(v+(s==='left'?gap:-gap),-100,100))
    },-limit,limit,.5,'','anatomy-'+id)
    if(!limit){
      for(const input of row.querySelectorAll('input,button'))input.disabled=true
      row.title='The two sides are at opposite limits. Adjust one side first.'
    }
    row.ondblclick=e=>{
      if(e.target.closest('.readout'))return
      for(const s of active)set(s,id,0)
      update()
    }
    panel.append(row)
  }
  panel.append(button('Reset '+region.toLowerCase(),()=>{
    for(const {id,paired} of anatomy[region])for(const s of activeSides(paired))set(s,id,0)
    update()
  },'RotateCcw','wide'),div('hint','Both adjusts the two sides together and preserves their difference. Double-click a label to reset it.'))
  return true
}
