import {timingSafeEqual} from 'node:crypto'
import {WebSocketServer} from 'ws'
import {endpoint,port,hello,proof,reply,sign} from '../src/automation/protocol.js'

export function editorOrigin(value){
  const url=new URL(value)
  if(url.origin!==value||!(url.protocol==='https:'||url.protocol==='http:'&&['localhost','127.0.0.1','[::1]'].includes(url.hostname)))
    throw Error('Use the exact HTTPS or loopback editor origin without a trailing slash.')
  return url.origin
}

// Only a stdio pair call opens a listener. Close it together with the sole
// authenticated socket. No command replay or automatic re-pair on reconnect.
export function createBridge(origin,defaultPort=port){
  editorOrigin(origin)
  let listener,peer,pending,pairing
  function close(reason='The editor disconnected. Pair again.'){
    const server=listener
    listener=peer=null
    for(const socket of server?.clients??[])socket.terminate()
    server?.close()
    pending?.finish(Error(reason))
    pairing?.finish(Error(reason))
  }
  function pair(code,signal,listenPort=defaultPort){
    if(listener)throw Error('A session is already connected or waiting for this MCP client.')
    return new Promise((resolve,reject)=>{
      const server=listener=new WebSocketServer({
        host:'127.0.0.1',port:listenPort,path:endpoint,maxPayload:16384,perMessageDeflate:false,
        verifyClient:({req})=>req.headers.origin===origin&&req.headers.host==='127.0.0.1:'+listenPort&&
          req.url===endpoint&&!server.clients.size&&!peer
      })
      const cancel=()=>close('Pairing cancelled.')
      const timer=setTimeout(()=>close('Pairing timed out. Enable MCP in the editor and check the origin and local network permission.'),20000)
      pairing={finish(error){
        clearTimeout(timer)
        signal?.removeEventListener('abort',cancel)
        pairing=null
        code=null
        if(error)reject(error)
        else resolve()
      }}
      server.on('error',()=>{if(server===listener)close('Cannot start the local bridge. Check the loopback port.')})
      server.on('connection',socket=>{
        let expected,checking=false
        socket.on('error',()=>socket.terminate())
        socket.on('close',()=>{if(server===listener)close()})
        socket.on('message',async(bytes,binary)=>{
          if(server!==listener)return
          try{
            if(binary||checking)throw Error()
            const packet=JSON.parse(bytes.toString())
            if(peer){
              const response=reply.parse(packet)
              if(pending?.id!==response.id)throw Error()
              pending.finish(response.error?Error(response.error):null,response.result)
            }else if(!expected){
              checking=true
              const {nonce}=hello.parse(packet)
              const signature=await sign(code,nonce,'bridge')
              expected=await sign(code,nonce,'editor')
              checking=false
              if(server===listener)socket.send(JSON.stringify({signature}))
            }else{
              const {signature}=proof.parse(packet)
              if(!timingSafeEqual(Buffer.from(expected),Buffer.from(signature)))throw Error()
              peer=socket
              pairing.finish()
            }
          }catch{if(server===listener)close('Invalid pairing or editor response. Enable MCP again.')}
        })
      })
      signal?.addEventListener('abort',cancel,{once:true})
      if(signal?.aborted)cancel()
    })
  }
  function call(name,args,signal){
    if(!peer)throw Error('Enable MCP in Humanoit and call humanoit_pair first.')
    if(pending)throw Error('Wait for the previous editor command.')
    const id=crypto.randomUUID()
    return new Promise((resolve,reject)=>{
      const cancel=()=>close('Command cancelled. Inspect the editor before retrying.')
      const timer=setTimeout(()=>close('Command timed out. Inspect the editor before retrying.'),12000)
      pending={id,finish(error,value){
        clearTimeout(timer)
        signal?.removeEventListener('abort',cancel)
        pending=null
        if(error)reject(error)
        else resolve(value)
      }}
      signal?.addEventListener('abort',cancel,{once:true})
      if(signal?.aborted)return cancel()
      peer.send(JSON.stringify({id,name,args}),error=>{if(error&&pending?.id===id)close()})
    })
  }
  return {pair,call,close}
}
