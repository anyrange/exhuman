// exhuman ships without the native NeDO cloth solver. Answer its routes the
// way the removed bake service did when the solver was missing, so the
// editor keeps falling back to the authored garment fit.
const local=/^(localhost|127\.0\.0\.1|\[::1\])(:\d{1,5})?$/i
const routes={
  '/api/clothing/bake':'The local NeDO cloth solver is unavailable in exhuman.',
  '/api/clothing/nedo/garment':'No pattern solver is available in exhuman.',
  '/api/clothing/nedo/metal':'No pattern solver is available in exhuman.'
}
function install(server){
  server.middlewares.use((req,res,next)=>{
    const reason=routes[req.url]
    if(!reason)return next()
    const stream=req.url!=='/api/clothing/bake'||req.headers.accept==='application/x-ndjson'
    res.setHeader('Content-Type','application/json')
    res.setHeader('Cache-Control','no-store')
    const reply=(status,data)=>{res.statusCode=status;res.end(JSON.stringify(data))}
    const {host,origin}=req.headers
    if(!local.test(host)||!['127.0.0.1','::1','::ffff:127.0.0.1'].includes(req.socket.remoteAddress)||
       (origin&&origin!=='http://'+host&&origin!=='https://'+host))return reply(403,{error:'Local requests only.'})
    if(req.method!=='POST'||req.headers['content-type']!=='application/json')return reply(400,{error:'POST application/json required.'})
    req.resume()
    if(stream)res.setHeader('Content-Type','application/x-ndjson')
    reply(503,{error:reason})
  })
}
export const clothUnavailable={name:'exhuman-cloth-unavailable',configureServer:install,configurePreviewServer:install}
