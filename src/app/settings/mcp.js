import {web} from '../../platform/host.js'
import {currentCompanion,ensureCompanion} from '../../platform/companion.js'
import {attr,button,div,h,info,span,toggle} from '../ui.js'

export function mcpPage(session){
  const status=attr(span('mcp-status'),{role:'status'})
  const connection=h('h3')
  const guidance=info('')
  const message=attr(info(''),{'aria-live':'polite'})
  const permission=toggle('Allow editor control',session.control,allowed=>{
    if(!session.enabled)return
    const who=session.paired?'the connected assistant':'the assistant that pairs with this code'
    if(allowed&&!window.confirm('Allow '+who+' to open panels and change hair and garment colors in this project?')){
      control.checked=false
      return
    }
    session.setControl(allowed)
  })
  const control=permission.querySelector('input')
  const lifetime=new AbortController()
  const action=button('Enable MCP',async()=>{
    if(session.enabled)return session.disable()
    if(!web)return session.enable(control.checked)
    const {signal}=lifetime
    action.disabled=control.disabled=true
    status.textContent='Checking Companion…'
    try{
      const ready=await ensureCompanion('mcp',{signal})
      if(signal.aborted)return
      const launcher=currentCompanion().services.mcp
      if(!ready||!launcher?.available){
        status.textContent=launcher?.reason||'MCP is off. Connect Companion and try again.'
        return
      }
      session.enable(control.checked,launcher)
    }catch{
      status.textContent='Could not reach Companion. Check that it is running and try again.'
    }finally{
      action.disabled=control.disabled=false
    }
  },'Link2','secondary')
  const copy=button('Copy instructions',async()=>{
    const line=session.pairingLine()
    if(!line)return
    try{
      await navigator.clipboard.writeText(line)
      message.textContent='Copied. Paste into your trusted local assistant.'
    }catch{
      manual.value=line
      manual.hidden=false
      manual.select()
      message.textContent='Copy the selected line and paste it into your local assistant.'
    }
  },'Copy','primary')
  const manual=attr(h('textarea'),{readonly:true,'aria-label':'One-time pairing instructions'})
  const retry=info('Start pairing with the copied instructions and allow local network access in your browser. Check that the assistant is using the port shown above.')
  const pair=div('mcp-pair',h('h3','','Pair your assistant'),
    info('Paste the instructions into an MCP client on this computer. The one-time code expires in five minutes. Only share it with a trusted assistant.'),
    copy,manual,message,retry)
  const content=div('mcp-page',
    div('setting-row',div('',connection,status),action),
    div('setting-check',permission,guidance),
    pair,
    info((web?'Companion includes the server and guide. The instructions include the local installation path.':
      'Requires a local Humanoit checkout with Node.js and dependencies installed.')+
      ' The bridge has no tools for files, keys, saving or export.'),
    info('MCP changes take effect without Save. Switching projects or reloading disconnects the assistant.'))
  function refresh(){
    connection.textContent='Local connection'+(session.enabled?' · Port '+session.port:'')
    status.textContent=session.status
    control.checked=session.control
    guidance.textContent=session.paired?
      (session.control?'Uncheck to return to inspect only.':'Check to allow panel changes and color edits.')+
      ' The editor reports busy while Settings is open. Close Settings before requesting edits.':
      'Allow the assistant to open panels and make undoable changes to hair and garment colors. You can change access while connected.'
    action.lastElementChild.textContent=session.enabled?'Disable MCP':'Enable MCP'
    pair.hidden=!session.enabled||session.paired
    retry.hidden=!session.retrying
    if(pair.hidden){
      manual.hidden=true
      manual.value=message.textContent=''
    }
  }
  refresh()
  session.changes.addEventListener('change',refresh)
  return {id:'mcp',title:'AI assistant (MCP)',scope:'This session',fields:[],content,
    aliases:'llm agent automation bridge model context protocol',
    dispose:()=>{lifetime.abort();session.changes.removeEventListener('change',refresh)}}
}
