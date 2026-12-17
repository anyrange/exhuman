import {commands,state} from './protocol.js'
import {editRegion} from '../clothing/wardrobe.js'

export class CommandError extends Error {}

function busyReason(ctx){
  const dialog=document.querySelector('dialog[open]')
  if(dialog)return dialog.matches?.('.settings-window')?'Close Settings before requesting edits.':'Finish the open dialog first.'
  if(ctx.loading)return 'Wait for the editor to finish loading.'
  if(ctx.clothing?.baking)return 'Wait for the clothing bake to finish.'
  if(ctx.clothing?.hasDraft())return 'Finish the clothing edit first.'
  if(ctx.hairPreview)return 'Finish the hair preview first.'
  if(ctx.comparing)return 'Exit comparison mode first.'
  if(ctx.pending)return 'Finish the active edit first.'
}

export function runEditorCommand(ctx,access,name,input){
  if(!Object.hasOwn(commands,name))throw new CommandError('Unknown editor tool.')
  const tool=commands[name],parsed=tool.inputSchema.safeParse(input)
  if(!parsed.success)throw new CommandError('Invalid editor arguments.')
  const reason=busyReason(ctx)
  if(!tool.readOnly){
    if(access!=='control')throw new CommandError('Inspect only. Ask the user to check Allow editor control in Settings → Integrations → AI assistant (MCP), then close Settings.')
    if(reason)throw new CommandError(reason)
  }
  const {panel,color,garment}=parsed.data
  const hair=()=>ctx.s.engine==='epic'&&['crop','bun','studio'].includes(ctx.s.look.hair)&&ctx.s.look.hairColor||null
  const items=()=>ctx.s.wardrobe?.items??[]
  const target=()=>items().find(item=>item.id===garment)
  switch(name){
    case 'humanoit_open_panel':
      if(panel==='Hair'&&ctx.s.engine!=='epic')throw new CommandError('Hair is unavailable for this character.')
      ctx.switchTab(panel,false,{Body:'Params',Hair:'Hairstyle',Clothing:'Outfit'}[panel])
      if(ctx.tab!==panel)throw new CommandError('Could not open this panel.')
      break
    case 'humanoit_set_hair_color':
      if(!hair())throw new CommandError('Apply a hairstyle before changing its color.')
      ctx.edit(s=>{s.look.hairColor=color},'commit',{panel:true})
      if(hair()!==color)throw new CommandError('The editor rejected this hair color.')
      break
    case 'humanoit_set_garment_color':
      if(!target())throw new CommandError('Unknown garment. Inspect the current outfit again.')
      ctx.edit(()=>editRegion(target(),'whole','material','color',color),'commit',{panel:true})
      if(target().regions.whole.material.color.toLowerCase()!==color.toLowerCase())throw new CommandError('The editor rejected this dye.')
      break
  }
  return state.parse({access,panel:ctx.tab,engine:ctx.s.engine,busy:!!reason,hairColor:hair(),
    garments:items().map(item=>({id:item.id,color:item.regions.whole.material.color}))})
}
