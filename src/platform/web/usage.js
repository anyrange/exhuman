// First-party counts only. No URLs, file names, event targets or key values.
const key='humanoit.usage'
const hosted=()=>location.origin==='https://humanoit.dev'
const privateMode=()=>navigator.doNotTrack==='1'||navigator.globalPrivacyControl===true
const options={credentials:'omit',referrerPolicy:'no-referrer',redirect:'error',cache:'no-store'}

export function usagePreference(){
  try{
    if(!hosted()||privateMode())return null
    return localStorage.getItem(key)!=='off'
  }catch{return null}
}

export function setUsagePreference(enabled){
  try{
    if(enabled)localStorage.removeItem(key)
    else localStorage.setItem(key,'off')
  }catch{return false}
  return true
}

function browserId(){
  if(!usagePreference())return
  let id=localStorage.getItem(key)
  if(!id){
    id=crypto.randomUUID()
    localStorage.setItem(key,id)
  }
  return id
}

// Never put analytics on the editor's startup path. Only start recording
// after the production host confirms that persistent reporting is enabled.
export function startUsage(){
  if(!usagePreference()||navigator.webdriver)return
  let ready=false,enabled=false,interaction=false,lastDay=-1,retryAt=0
  async function send(event){
    try{
      const id=navigator.locks?await navigator.locks.request(key,browserId):browserId()
      if(!id)return false
      const response=await fetch('/activity',{...options,method:'POST',keepalive:true,
        signal:AbortSignal.timeout(8000),headers:{'Content-Type':'application/json'},
        body:JSON.stringify({id,event})})
      return response.status===204
    }catch{return false}
  }
  function report(){
    if(!enabled||document.visibilityState!=='visible')return
    if(!interaction)return void send(ready?'ready':'visit')
    const now=Date.now(),day=Math.floor(now/86400000)
    if(lastDay===day||now<retryAt)return
    retryAt=now+10000
    send('active').then(ok=>{
      if(ok){lastDay=day;retryAt=0}
    })
  }
  function active(e){
    if(!e.isTrusted||document.visibilityState!=='visible')return
    interaction=true
    report()
  }
  async function enable(){
    try{
      const response=await fetch('/activity',{...options,method:'HEAD',signal:AbortSignal.timeout(8000)})
      if(response.status!==204)return
      enabled=true
      if(document.visibilityState==='visible')report()
      else document.addEventListener('visibilitychange',report,{once:true})
    }catch{/* Optional counts must not interrupt startup. */}
  }
  void enable()
  return ()=>{
    ready=true
    report()
    for(const event of ['pointerdown','keydown','wheel'])
      window.addEventListener(event,active,{capture:true,passive:true})
  }
}
