// Humanoit uses the NixieFX metadata convention on the shared account.
// Only the web server holds Stripe credentials and creates Checkout Sessions.
import {createHmac,randomUUID,timingSafeEqual} from 'node:crypto'

const tiers=[
  {id:'espresso',label:'Espresso',note:'A quick thank-you',amount:500},
  {id:'latte',label:'Latte',note:'The usual round',amount:1000},
  {id:'thanks',label:'A big thank-you',note:'I love what you’re building',amount:7900}
].map(tier=>({...tier,display:'$'+tier.amount/100}))

function checkoutForm(tier,origin){
  // Returning to the launcher keeps the original tab's workspace lock intact.
  const form=new URLSearchParams({
    mode:'payment',submit_type:'donate',
    'line_items[0][quantity]':'1',
    'line_items[0][price_data][currency]':'usd',
    'line_items[0][price_data][unit_amount]':String(tier.amount),
    'line_items[0][price_data][product_data][name]':'Humanoit coffee — '+tier.label,
    'line_items[0][price_data][product_data][description]':'A voluntary tip supporting Humanoit development.',
    'payment_intent_data[description]':'Humanoit coffee ('+tier.label+')',
    'custom_text[submit][message]':'Thank you for keeping Humanoit going.',
    success_url:origin+'/?coffee=thanks&tier='+tier.id,
    cancel_url:origin+'/?coffee=cancelled',
    expires_at:String(Math.floor(Date.now()/1000)+3600)
  })
  const metadata={app:'humanoit',kind:'coffee',tier:tier.id,analytics_checkout_id:randomUUID()}
  for(const [name,value] of Object.entries(metadata)){
    form.set('metadata['+name+']',value)
    form.set('payment_intent_data[metadata]['+name+']',value)
  }
  return form
}

function permittedOrigin(req,siteOrigin){
  const origin=req.headers.origin
  if(origin===siteOrigin)return origin
  // Only a connection to an actual loopback listener can return to localhost.
  const {localAddress,localPort}=req.socket
  if(['127.0.0.1','::1','::ffff:127.0.0.1'].includes(localAddress)&&
    ['localhost','127.0.0.1','[::1]'].some(host=>origin==='http://'+host+':'+localPort))return origin
}

function checkoutLimit(){
  const counts=new Map()
  let until=0
  return req=>{
    const now=Date.now()
    if(now>=until){counts.clear();until=now+60000}
    const ip=req.headers['x-real-ip']||req.socket.remoteAddress
    const count=counts.get(ip)||0
    if(count>=12||counts.size>=4096)return false
    counts.set(ip,count+1)
    return true
  }
}

async function body(req,limit){
  const chunks=[]
  let size=0
  for await(const chunk of req.iterator({destroyOnReturn:false})){
    size+=chunk.length
    if(size>limit){req.resume();throw Error('Too large')}
    chunks.push(chunk)
  }
  return Buffer.concat(chunks)
}

function signed(raw,header,secret){
  const parts=String(header).split(',').map(s=>s.trim())
  const time=parts.find(item=>/^t=\d+$/.test(item))?.slice(2)
  if(!time||Math.abs(Math.floor(Date.now()/1000)-Number(time))>300)return false
  const expected=createHmac('sha256',secret).update(time+'.').update(raw).digest()
  return parts.some(item=>/^v1=[0-9a-f]{64}$/i.test(item)&&timingSafeEqual(expected,Buffer.from(item.slice(3),'hex')))
}

// Optional NixieFX-style measurement. The return URL is never evidence of
// payment. Only forward confirmed Humanoit amounts, with no customer details.
async function reportPayment(event,token,request){
  const session=event?.data?.object,meta=session?.metadata
  const tier=tiers.find(t=>t.id===meta?.tier)
  if(!['checkout.session.completed','checkout.session.async_payment_succeeded'].includes(event?.type)||
    session?.payment_status!=='paid'||meta?.app!=='humanoit'||meta.kind!=='coffee'||
    !tier||session.currency!=='usd'||session.amount_total!==tier.amount||
    !/^[0-9a-f-]{36}$/.test(meta.analytics_checkout_id))return
  const id=meta.analytics_checkout_id
  const response=await request('https://us.i.posthog.com/capture/',{
    method:'POST',headers:{'Content-Type':'application/json'},signal:AbortSignal.timeout(5000),redirect:'error',
    body:JSON.stringify({api_key:token,event:'coffee_payment_completed',uuid:id,
      properties:{distinct_id:'stripe_checkout:'+id,$process_person_profile:false,checkout_id:id,
        tier:tier.id,amount:tier.amount,currency:'usd'}})
  })
  if(!response.ok)throw Error('Analytics unavailable')
}

// /api/ is reserved for private, worker-only editor files. Keep these public
// routes separate so existing service workers also pass them to the host.
export function coffeeRoutes({secretKey=process.env.STRIPE_SECRET_KEY,
  siteOrigin=process.env.HUMANOIT_SITE_ORIGIN||'https://humanoit.dev',
  webhookSecret=process.env.STRIPE_WEBHOOK_SECRET,token=process.env.POSTHOG_PROJECT_TOKEN,request=fetch}={}){
  const take=checkoutLimit()
  return async function coffee(req,res,next){
    if(!req.url.startsWith('/coffee/'))return next()
    const route=req.url.split('?')[0]
    function send(status,data){
      res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store',
        'X-Content-Type-Options':'nosniff'})
      res.end(JSON.stringify({ok:status===200,...data}))
    }
    const fail=(status,error)=>send(status,{error})
    if(route==='/coffee/config'){
      if(!['GET','HEAD'].includes(req.method))return fail(405,'Method not allowed')
      return send(200,{enabled:Boolean(secretKey),currency:'usd',tiers})
    }
    if(route!=='/coffee/checkout'&&route!=='/coffee/webhook')return fail(404,'Not found')
    if(req.method!=='POST')return fail(405,'Method not allowed')
    if(route==='/coffee/webhook'){
      if(!webhookSecret||!token)return fail(503,'Webhook not configured')
      let event
      try{
        const raw=await body(req,128*1024)
        if(!signed(raw,req.headers['stripe-signature'],webhookSecret))return fail(400,'Invalid signature')
        event=JSON.parse(raw)
      }catch{return fail(400,'Invalid request')}
      try{await reportPayment(event,token,request)}
      catch{return fail(502,'Analytics unavailable')}
      return send(200,{received:true})
    }

    if(!secretKey)return fail(503,'Donations are not switched on yet.')
    const origin=permittedOrigin(req,siteOrigin)
    if(!origin)return fail(403,'Origin not allowed')
    if(req.headers['content-type']?.split(';')[0]!=='application/json')return fail(415,'Expected JSON.')
    if(!take(req))return fail(429,'Too many attempts — give it a minute.')
    let id
    try{id=JSON.parse(await body(req,4096))?.tier}
    catch{return fail(400,'Invalid request.')}
    const tier=tiers.find(item=>item.id===id)
    if(!tier)return fail(400,'Unknown coffee size.')
    try{
      const response=await request('https://api.stripe.com/v1/checkout/sessions',{
        method:'POST',headers:{Authorization:'Bearer '+secretKey},body:checkoutForm(tier,origin),
        redirect:'error',signal:AbortSignal.timeout(12000)
      })
      if(!response.ok)throw Error('Stripe rejected the session')
      const {url}=await response.json()
      if(!url?.startsWith('https://checkout.stripe.com/'))throw Error('Unexpected checkout URL')
      return send(200,{url})
    }catch{
      return fail(502,'Stripe could not start the checkout. Please try again.')
    }
  }
}
