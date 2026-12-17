import {smoothRegions} from '../head/smoothing.ts'
import {button,choose,div,info,slider,titleRow,toggle} from './ui.ts'

export function smoothingPanel(ctx,ui){
  const brush=ui.brush??={radius:16,strength:40,mirror:true}
  const areas=smoothRegions.map(id=>{
    const read=s=>s.head.smoothing?.[id]??0
    return slider(ctx,{label:id[0].toUpperCase()+id.slice(1),min:0,max:100,unit:'%'},
      ()=>read(ctx.s),(value,phase)=>ctx.edit(s=>{(s.head.smoothing??={})[id]=value},phase),{saved:read})
  })
  const field=(key,label,min,max,unit)=>slider(ctx,{label,min,max,unit},()=>brush[key],v=>{brush[key]=v})
  return div('pad stack',
    titleRow('Surface smoothing',button('Reset all',()=>ctx.edit(s=>{delete s.head.smoothing},'commit',{panel:true}),'RotateCcw','link')),
    ...areas,
    titleRow('Brush',toggle('Mirror',brush.mirror,v=>{brush.mirror=v})),
    choose('Brush mode',['Orbit','Paint','Erase'],ctx.adding?brush.mode:'Orbit',mode=>{
      brush.mode=mode;ctx.adding=mode!=='Orbit';ctx.panel(true);ctx.repaint()
    }),
    field('radius','Radius',4,40,'mm'),field('strength','Strength',1,100,'%'),
    info(ctx.adding?'Drag on the cheeks, chin or forehead. Press Esc to cancel a stroke.':
      'Paint adds smoothing. Erase brings back the original surface. The eyes, nose and lips stay protected.'),
    button('Clear brush strokes',()=>ctx.edit(s=>{if(s.head.smoothing)delete s.head.smoothing.paint},'commit',{panel:true}),'','secondary fill'))
}
