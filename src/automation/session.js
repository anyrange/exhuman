import {mcpPorts} from '../../companion/ports.mjs'
import {endpoint,port,proof,request,sign} from './protocol.js'
import {CommandError,runEditorCommand} from './editor.js'

const duration=5*60_000
export function editorSession(ctx){
  const changes=new EventTarget()
  let active=null,message='Off'
  function update(value){
    message=value
    changes.dispatchEvent(new Event('change'))
  }
  function connected(){
    update('Connected · '+(active.access==='control'?'Editor control':'Inspect only'))
  }
  function setControl(allowed){
    if(!active)return
    active.access=allowed?'control':'inspect'
    if(active.paired)connected()
    else update(message)
  }
  function disable(reason='Off'){
    const old=active
    active=null
    clearTimeout(old?.expiry)
    clearTimeout(old?.retry)
    old?.socket?.close()
    update(reason)
  }
  function connect(session){
    if(session!==active)return
    if(Date.now()>=session.until)return disable('Pairing expired. Enable again for a new code.')
    let socket
    try{socket=session.socket=new WebSocket('ws://127.0.0.1:'+session.port+endpoint)}
    catch{return disable('Local connections are blocked in this browser.')}
    const nonce=crypto.randomUUID()
    let checking=false
    socket.onopen=()=>{if(active===session)socket.send(JSON.stringify({nonce}))}
    socket.onclose=()=>{
      if(session!==active||socket!==session.socket)return
      if(session.paired)return disable('Disconnected')
      if(!session.retrying){
        session.retrying=true
        update('Bridge unreachable · Retrying every 2.5 seconds')
      }
      session.retry=setTimeout(()=>connect(session),2500)
    }
    socket.onmessage=async({data})=>{
      if(session!==active||socket!==session.socket)return
      try{
        if(ctx.origin!==session.origin)return disable('Project changed')
        if(typeof data!=='string'||data.length>4096)throw Error()
        const packet=JSON.parse(data)
        if(!session.paired){
          if(checking||Date.now()>=session.until)throw Error()
          checking=true
          const packetProof=proof.parse(packet)
          const expected=await sign(session.code,nonce,'bridge')
          if(expected!==packetProof.signature)throw Error()
          const signature=await sign(session.code,nonce,'editor')
          if(session!==active||socket!==session.socket)return
          if(Date.now()>=session.until||ctx.origin!==session.origin)throw Error()
          socket.send(JSON.stringify({signature}))
          session.paired=true
          session.code=null
          clearTimeout(session.expiry)
          connected()
          return
        }
        const {id,name,args}=request.parse(packet)
        let result
        try{result=runEditorCommand(ctx,session.access,name,args)}
        catch(e){
          socket.send(JSON.stringify({id,error:e instanceof CommandError?e.message:'Could not run this editor command.'}))
          return
        }
        socket.send(JSON.stringify({id,result}))
      }catch{if(session===active)disable('Pairing or protocol error. Enable again for a new code.')}
    }
  }
  function enable(control,launcher){
    if(active)return
    const code=crypto.randomUUID()
    active={code,launcher,port:mcpPorts.includes(launcher?.port)?launcher.port:port,access:control?'control':'inspect',origin:ctx.origin,until:Date.now()+duration,
      expiry:setTimeout(()=>disable('Pairing expired. Enable again for a new code.'),duration)}
    update('Ready to pair · Copy instructions below')
  }
  window.addEventListener('humanoit-companion-disconnected',()=>{
    if(active?.launcher)disable('Companion disconnected')
  })
  window.addEventListener('pagehide',()=>disable())
  return {
    enable,disable,setControl,changes,
    get port(){return active?.port},
    get retrying(){return !!active?.retrying&&!active.paired},
    get status(){return message},
    get enabled(){return !!active},
    get control(){return active?.access==='control'},
    get paired(){return !!active?.paired},
    pairingLine(){
      if(!active?.code||Date.now()>=active.until)return ''
      if(!active.retry&&!active.socket){
        const session=active
        // The client opens its listener only when it receives the code.
        // Give it a moment to start before probing loopback.
        active.retry=setTimeout(()=>connect(session),2000)
        update('Waiting for the local MCP bridge')
      }
      const {launcher}=active
      const start=launcher?'Use the Humanoit Companion MCP stdio server with this configuration '+
        JSON.stringify({command:launcher.command,args:[...launcher.args,location.origin]}):
        'From my trusted Humanoit checkout, use the local MCP stdio server (node mcp/server.mjs '+location.origin+
        ', resolve the script to its absolute path)'
      return start+
        ' on this computer. Read humanoit://guide, call humanoit_pair with code '+active.code+
        (launcher?' and port '+active.port:'')+
        ', then call humanoit_inspect and wait for my instructions. Do not store the code in configuration.'
    }
  }
}
