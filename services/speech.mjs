import {spawn} from 'node:child_process'
import {voiceCommand,voiceInstalled} from '../companion/native.mjs'
const local=/^(localhost|127\.0\.0\.1|\[::1\])(:\d{1,5})?$/i
const limit=16000*4*600

function install(server){
  let running
  server.httpServer?.once('close',()=>running?.kill())
  server.middlewares.use('/api/voice/bake',async(req,res)=>{
    res.setHeader('Cache-Control','no-store')
    function error(code,message){
      if(res.destroyed||res.writableEnded)return
      res.writeHead(code,{'Content-Type':'text/plain'})
      res.end(message)
    }
    const {host,origin}=req.headers
    if(!local.test(host)||!['127.0.0.1','::1','::ffff:127.0.0.1'].includes(req.socket.remoteAddress)||
      origin&&origin!=='http://'+host&&origin!=='https://'+host)return error(403,'Local requests only.')
    if(req.method!=='POST'||req.headers['content-type']!=='application/octet-stream')return error(400,'Expected mono PCM audio.')
    if(!voiceInstalled())
      return error(503,'The local MetaHuman models or Python environment are missing. Check ~/Humanoit/PrivateAssets/Speech/ and its .venv.')
    const chunks=[]
    let size=0
    try{
      for await(const chunk of req){
        if((size+=chunk.length)>limit)return error(413,'Choose a recording up to 10 minutes.')
        chunks.push(chunk)
      }
    }catch{return error(400,'Audio transfer interrupted.')}
    if(size<1280||size%4)return error(400,'Choose a longer recording.')
    if(running)return error(409,'Another voice is baking. Try again when it finishes.')
    const {program,args,options}=voiceCommand
    const child=running=spawn(program,args,{...options,timeout:300000})
    res.once('close',()=>{if(!res.writableEnded)child.kill()})
    const output=[]
    child.stdout.on('data',buf=>output.push(buf))
    child.stderr.on('data',buf=>(server.config?.logger??console).warn(buf.toString().slice(0,800)))
    child.on('error',()=>error(503,'Unable to start the local MetaHuman solver.'))
    child.stdin.on('error',()=>child.kill())
    child.on('close',code=>{
      running=null
      if(res.destroyed||res.writableEnded)return
      if(code!==0)return error(500,'MetaHuman could not bake this recording. Check the local server log.')
      res.writeHead(200,{'Content-Type':'application/octet-stream'})
      res.end(Buffer.concat(output))
    })
    child.stdin.end(Buffer.concat(chunks))
  })
}
export const voiceService={name:'local-voice-bake',configureServer:install,configurePreviewServer:install}
