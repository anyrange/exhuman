import {packagesPage} from './packages.js'
import {attr,button,choose,div,fmt,h,info,pressed,select,span,titleRow,toggle} from '../ui.js'
import {captureSizes,textureSizes,units} from '../preferences.js'
import {companionPage} from './companion.js'
import {mcpPage} from './mcp.js'
import {web} from '../../platform/host.js'
import {cameraPanel} from '../camera-panel.js'
import {bindColors} from '../nixie/color.js'
import {routines} from '../../motion/routines.js'
import {defaultTint} from '../../studio/base-layer.js'

function option(label,control,help){
  return div('setting-row',div('',h('h3','',label),help&&info(help)),control)
}
function check(label,value,change,help){
  return div('setting-check',toggle(label,value,change),info(help))
}
function editor(ctx,draft,change){
  const height=ctx.stage.figure.geometry.boundingBox.max.y*100
  const readout=h('output')
  const sample=div('settings-ruler',div('split',span('','Current height'),readout),div('settings-ticks'))
  const buttons=choose('Measurement units',units,draft.units,value=>{
    change('units',value)
    refresh()
  })
  function refresh(){
    for(const b of buttons.children)pressed(b,b.dataset.id===draft.units)
    const factor={mm:10,cm:1,in:1/2.54}[draft.units]
    readout.textContent=fmt(height*factor,draft.units==='mm'?0:1)+' '+draft.units
  }
  refresh()
  const reset=button('Reset panel widths',()=>{
    change('toolsleftWidth',0)
    change('propertiesrightWidth',0)
    reset.disabled=true
    reset.lastChild.textContent='Default widths'
  },'RotateCcw','secondary')
  reset.disabled=!draft.toolsleftWidth&&!draft.propertiesrightWidth
  return div('settings-editor',h('h3','','Measurement units'),buttons,sample,
    check('Show slider limits',draft.showEnds,v=>change('showEnds',v),
      'Show minimum and maximum values below body sliders.'),
    option('Workspace',reset,'Character editor and Properties panels.'),
    check('Collapse character editor',draft.toolsCollapsed,v=>change('toolsCollapsed',v),
      'Keep the section icons visible when the tools are collapsed.'))
}

function bodyRanges(draft,change){
  const write=(key,value)=>change('ranges',{...draft.ranges,[key]:value})
  const slider=attr(h('input'),{type:'range',min:1,max:5,step:.1,'aria-label':'Range multiplier'})
  const output=h('output')
  slider.value=draft.ranges.multiplier
  const update=()=>output.textContent=fmt(slider.valueAsNumber,1)+'×'
  slider.oninput=()=>{write('multiplier',slider.valueAsNumber);update()}
  update()
  const multiplier=div('settings-multiplier',div('split',span('','Range multiplier'),slider,output),
    info('The fitted measurement may differ from targets outside the trained range.'))
  multiplier.hidden=!draft.ranges.unlock
  return div('',
    check('Show measurements',draft.ranges.showMeasurements,v=>write('showMeasurements',v),'Display measurement guides for pinned targets.'),
    check('Scale ranges by height',draft.ranges.scaleByHeight,v=>write('scaleByHeight',v),'Adjust target limits to the character’s height.'),
    check('Unlock body ranges',draft.ranges.unlock,v=>{write('unlock',v);multiplier.hidden=!v},'Extend the limits on body sliders.'),
    multiplier)
}

function fabric(ctx,draft,change,studio){
  const name=studio?'Studio one-piece':'Base layer'
  const color=attr(h('input'),{type:'color','aria-label':name+' color'})
  const hex=attr(h('input','base-hex'),{type:'text','aria-label':name+' hex color',maxlength:7,spellcheck:false})
  const opacity=attr(h('input'),{type:'range',min:0,max:100,step:1,'aria-label':'Tint opacity'})
  const percent=h('output')
  function refresh(){
    color.value=studio?draft.studioOnePiece.color:draft.baseLayerColor??ctx.s.look.skin
    hex.value=color.value.toUpperCase()
    if(studio){
      opacity.value=draft.studioOnePiece.opacity
      percent.textContent=opacity.value+'%'
      opacity.setAttribute('aria-valuetext',percent.textContent)
    }
  }
  function apply(value){
    if(studio)change('studioOnePiece',value===null?defaultTint:{color:value,opacity:opacity.valueAsNumber})
    else change('baseLayerColor',value)
    refresh()
  }
  color.oninput=opacity.oninput=()=>apply(color.value)
  hex.oninput=()=>{
    const value=hex.value.trim().replace(/^#/,'')
    if(/^[0-9a-f]{6}$/i.test(value))apply('#'+value.toLowerCase())
  }
  hex.onchange=refresh
  hex.onkeydown=e=>{if(e.key==='Enter')hex.blur()}
  refresh()
  const panel=div('base-layer-settings',titleRow(studio?'Fabric tint':'Export base layer',
    button(studio?'Reset tint':'Reset color',()=>apply(null),'RotateCcw','link')),
    div('split',span('',studio?'Tint color':'Top and shorts'),div('swatches',h('label','add-color',color),hex)),
    studio&&div('split tint-opacity',span('','Tint opacity'),opacity,percent),
    info(studio?'Turn off Show clothing in Studio to see the tint over the opaque fabric.':
      'Applies to the fitted layer in texture exports. Reset to follow each character’s skin color.'))
  bindColors(panel)
  return panel
}

// Both the viewport inspector and the application dialog use these fields.
export function viewportPages(ctx,draft,change){
  const epic=ctx.s.engine==='epic'
  const flag=(key,label,description)=>check(label,draft[key],v=>change(key,v),description)
  return [
      {id:'overlays',title:'Overlays',fields:['ruler','allBones'],aliases:'guides pose skeleton bones',
        content:div('',flag('ruler','Height ruler','Show a scale beside the character in full-body views.'),
          flag('allBones','Show all joints in Rig view','Include secondary joints in Rig view and the Skeleton tool.'))},
      {id:'camera',title:'Camera',fields:['camera'],project:true,aliases:'lens fov clipping projection zoom orbit',
        content:cameraPanel(ctx,draft,change)},
      {id:'studio',title:'Studio one-piece',fields:['studioOnePiece'],aliases:'clothing suit colour',
        content:fabric(ctx,draft,change,true)},
      epic&&{id:'playback',title:'Playback',fields:['routine','sitting.fullBake'],aliases:'animation motion dynamic preview cache',
        content:div('',option('Preview routine',select('Preview routine',routines,draft.routine,v=>change('routine',v)),'The five-second loop in Body.'),
          flag('sitting.fullBake','Bake full clip before playback','Cache the entire Sitting clip first. Turn off for a quicker start with possible pauses.'))}
  ].filter(Boolean)
}

// Pages own their controls and searchable aliases. The dialog retains the
// mounted controls across navigation, including partially typed values.
export function settingsPages(ctx,session,integrations,changed){
  const {draft}=session
  function change(key,value){session.change(key,value);changed()}
  const epic=ctx.s.engine==='epic'
  const flag=(key,label,description)=>check(label,draft[key],v=>change(key,v),description)
  const size=(key,label,choices)=>select(label,choices,draft[key],v=>change(key,+v))
  return [
    {title:'General',icon:'SlidersHorizontal',pages:[
      {id:'editor',title:'Editor',fields:['units','showEnds','toolsCollapsed','toolsleftWidth','propertiesrightWidth'],aliases:'measurements cm mm in inches centimeters millimeters range limits',
        content:editor(ctx,draft,change)},
      epic&&{id:'ranges',title:'Body ranges',fields:['ranges'],project:true,aliases:'pins bounds',
        content:bodyRanges(draft,change)}
    ]},
    {title:'Viewport',icon:'Monitor',pages:viewportPages(ctx,draft,change)},
    {title:'Export',icon:'Download',pages:[
      {id:'capture',title:'Image capture',fields:['captureSize','transparentPNG'],aliases:'screenshot snapshot',
        content:div('',option('PNG resolution',size('captureSize','PNG resolution',captureSizes),'Size of the longest edge.'),
          flag('transparentPNG','Transparent background','Hide the backdrop and floor in captured images.'))},
      {id:'textures',title:'Textures',fields:['textureSize','baseLayerColor'],aliases:'resolution maps glb colour',
        content:div('',option('Texture size per tile',size('textureSize','Texture size',textureSizes)),fabric(ctx,draft,change,false))}
    ]},
    {title:'Integrations',icon:'LockKeyhole',pages:[packagesPage(),web&&companionPage(session,change),mcpPage(ctx.assistant),...integrations.pages]}
  ].map(group=>({...group,pages:group.pages.filter(Boolean)}))
}
