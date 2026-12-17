// One record per browser with just the most recent day for each milestone.
// Daily totals survive independently. No event log or individual timeline.
import {createHash,createHmac,randomBytes,timingSafeEqual} from 'node:crypto'
import {createRequire} from 'node:module'
import {usageLogin,usagePage} from './usage-page.mjs'

const levels=['visit','ready','active']
const dayMs=86400000
const sessionMs=30*dayMs
const cookieName='__Secure-humanoit-usage'
const cookie=token=>cookieName+'='+token+'; Path=/usage/; Secure; HttpOnly; SameSite=Lax; Max-Age='+(token?sessionMs/1000:0)
const iso=day=>new Date(day*dayMs).toISOString().slice(0,10)
const digest=value=>createHash('sha256').update(value).digest()

export function usageStore(file,now=Date.now){
  // Keep SQLite out of ordinary previews, including older Node 22 builds.
  const {DatabaseSync}=createRequire(import.meta.url)('node:sqlite')
  const db=new DatabaseSync(file)
  const today=()=>Math.floor(now()/dayMs)
  db.exec(`
    PRAGMA journal_mode=WAL;
    CREATE TABLE IF NOT EXISTS browsers(
      id BLOB PRIMARY KEY, visit INTEGER NOT NULL, ready INTEGER, active INTEGER
    ) WITHOUT ROWID;
    CREATE TABLE IF NOT EXISTS daily(
      day INTEGER PRIMARY KEY, visitors INTEGER, newVisitors INTEGER,
      ready INTEGER, active INTEGER, newActive INTEGER
    );
    CREATE TABLE IF NOT EXISTS sessions(
      key BLOB PRIMARY KEY, expires INTEGER NOT NULL
    ) WITHOUT ROWID;
  `)
  const find=db.prepare('SELECT visit, ready, active FROM browsers WHERE id=?')
  const save=db.prepare('INSERT OR REPLACE INTO browsers VALUES (?,?,?,?)')
  const add=db.prepare(`INSERT INTO daily VALUES(?,?,?,?,?,?) ON CONFLICT(day) DO UPDATE SET
    visitors=visitors+excluded.visitors, newVisitors=newVisitors+excluded.newVisitors,
    ready=ready+excluded.ready, active=active+excluded.active, newActive=newActive+excluded.newActive`)
  add.run(today(),0,0,0,0,0)
  const range=db.prepare(`SELECT count(*) visitors, count(ready) FILTER(WHERE ready>=?) ready,
    count(active) FILTER(WHERE active>=?) active FROM browsers WHERE visit>=?`)
  const days=db.prepare('SELECT * FROM daily ORDER BY day DESC')
  return {
    close:()=>db.close(),
    remember(key){
      db.prepare('DELETE FROM sessions WHERE expires<=?').run(now())
      db.prepare('INSERT INTO sessions VALUES(?,?)').run(key,now()+sessionMs)
    },
    valid:key=>!!db.prepare('SELECT 1 FROM sessions WHERE key=? AND expires>?').get(key,now()),
    forget:key=>db.prepare('DELETE FROM sessions WHERE key=?').run(key),
    record(id,event){
      const key=digest(id)
      const day=today()
      const previous=find.get(key)
      if(previous?.[event]===day)return
      // A higher milestone implies all earlier ones, even if requests arrive
      // out of order or a tab stays open while the UTC date changes.
      const ready=event!=='visit'?day:previous?.ready??null
      const active=event==='active'?day:previous?.active??null
      db.exec('BEGIN IMMEDIATE')
      try{
        save.run(key,day,ready,active)
        add.run(day,Number(previous?.visit!==day),Number(!previous),
          Number(ready===day&&previous?.ready!==day),
          Number(active===day&&previous?.active!==day),Number(active===day&&previous?.active==null))
        db.exec('COMMIT')
      }catch(error){db.exec('ROLLBACK');throw error}
    },
    report(){
      const end=today()
      const history=new Map(days.all().map(row=>[row.day,row]))
      const daily=[]
      const start=Math.min(end,...history.keys())
      for(let d=end;d>=start;d--){
        const {visitors=0,newVisitors=0,ready=0,active=0,newActive=0}=history.get(d)??{}
        daily.push({day:iso(d),visitors,newVisitors,returningVisitors:visitors-newVisitors,
          ready,active,newActive,returningActive:active-newActive})
      }
      const since=day=>({...range.get(day,day,day)})
      return {daily,week:since(end-6),month:since(end-29),all:since(0)}
    }
  }
}

function limit(max){
  const counts=new Map()
  let until=0
  return req=>{
    const now=Date.now()
    if(now>=until){counts.clear();until=now+60000}
    const ip=req.headers['x-real-ip']||req.socket.remoteAddress
    const count=counts.get(ip)||0
    if(count>=max||counts.size>=16384)return false
    counts.set(ip,count+1)
    return true
  }
}

async function readBody(req,limit){
  const bytes=[]
  let size=0
  for await(const chunk of req.iterator({destroyOnReturn:false})){
    size+=chunk.length
    if(size>limit){req.resume();return null}
    bytes.push(chunk)
  }
  return Buffer.concat(bytes).toString()
}

export function usageRoutes({file,password,now}={}){
  if(!file||!password)return
  if(!/^[a-f0-9]{64}$/.test(password))throw Error('Expected a random 32-byte hex usage password.')
  const store=usageStore(file,now)
  const expected=digest(password)
  // Only a keyed digest is persisted. Rotating the Railway secret invalidates
  // existing sessions without affecting visitor counts.
  const sessionKey=token=>createHmac('sha256',password).update(token).digest()
  const take=limit(240),loginAttempt=limit(8)
  async function handle(req,res){
    res.setHeader('Cache-Control','private, no-store')
    res.setHeader('X-Content-Type-Options','nosniff')
    res.setHeader('Referrer-Policy','same-origin')
    res.setHeader('X-Robots-Tag','noindex, nofollow')
    res.setHeader('Content-Security-Policy',"default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'")
    const done=status=>res.writeHead(status).end()
    if(req.url==='/activity'){
      if(req.method==='HEAD')return done(204)
      if(req.method!=='POST')return done(405)
      if(req.headers.origin!=='https://humanoit.dev')return done(403)
      if(req.headers.dnt==='1'||req.headers['sec-gpc']==='1')return done(204)
      if(req.headers['content-type']!=='application/json')return done(415)
      if(!take(req))return done(429)
      const raw=await readBody(req,128)
      if(raw===null)return done(413)
      let body
      try{body=JSON.parse(raw)}catch{return done(400)}
      if(!levels.includes(body?.event)||typeof body.id!=='string'||Object.keys(body).length!==2||
        !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(body.id))return done(400)
      store.record(body.id,body.event)
      return done(204)
    }
    const token=req.headers.cookie?.split(';').map(s=>s.trim()).find(s=>s.startsWith(cookieName+'='))?.slice(cookieName.length+1)
    const key=token&&sessionKey(token)
    const login=(status,message)=>res.writeHead(status,{'Content-Type':'text/html; charset=utf-8'}).end(usageLogin(message))
    if(req.url==='/usage/login'||req.url==='/usage/logout'){
      if(req.method!=='POST')return done(405)
      if(req.headers.origin!=='https://humanoit.dev')return done(403)
      if(req.url==='/usage/logout'){
        if(key)store.forget(key)
        res.setHeader('Set-Cookie',cookie(''))
      }else{
        if(!loginAttempt(req))return login(429,'Too many attempts. Try again in a minute.')
        if(req.headers['content-type']?.split(';')[0]!=='application/x-www-form-urlencoded')return done(415)
        const raw=await readBody(req,512)
        if(raw===null)return done(413)
        const value=new URLSearchParams(raw).get('password')||''
        if(!timingSafeEqual(expected,digest(value)))return login(401,'Incorrect password.')
        const fresh=randomBytes(32).toString('hex')
        if(key)store.forget(key)
        store.remember(sessionKey(fresh))
        res.setHeader('Set-Cookie',cookie(fresh))
      }
      return res.writeHead(303,{Location:'/usage/'}).end()
    }
    if(!['/usage/','/usage/daily.csv','/usage/report.json'].includes(req.url))return done(404)
    if(req.method!=='GET')return done(405)
    if(!key||!store.valid(key))return req.url==='/usage/'?login(200):done(401)
    const report=store.report()
    if(req.url==='/usage/daily.csv'){
      res.setHeader('Content-Disposition','attachment; filename="humanoit-daily.csv"')
      res.setHeader('Content-Type','text/csv; charset=utf-8')
      return res.end([Object.keys(report.daily[0]),...report.daily.map(Object.values)].join('\r\n')+'\r\n')
    }
    if(req.url==='/usage/report.json'){
      res.setHeader('Content-Type','application/json')
      return res.end(JSON.stringify(report))
    }
    res.setHeader('Content-Type','text/html; charset=utf-8')
    res.end(usagePage(report))
  }
  return {handle,close:store.close}
}
