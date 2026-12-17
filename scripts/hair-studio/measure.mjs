// Reproduce the CPU portion of the standard 5 s Dynamic hair loop.
// From Humanoit run node scripts/hair-studio/measure.mjs path/to/style.hair
// No editor, external service, project write, browser or GPU required.
import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'
import {cpus} from 'node:os'
import {unzipSync, strFromU8} from 'fflate'
import {Group} from 'three'
import {rig} from '../../scripts/qa/shape.mjs'
import {registerHooks} from 'node:module'
import {blendContacts} from '../../src/hair-studio/follower-contact.js'
import {N} from '../../src/hair-studio/curves.js'

// Time the existing solver and field builder independently in this process.
// The wrapper only changes the two function exports in memory. Node 24+.
const timers = globalThis.hairBenchmarkTimers = {}
const hook = registerHooks({load(url, context, next){
  const loaded=next(url,context)
  const name=url.endsWith('/hair-studio/contact.js')?'contactField':
    url.endsWith('/hair-studio/dynamics.js')?'simulate':null
  if(!name)return loaded
  const signature='export function '+name+'('
  const source=Buffer.from(loaded.source).toString()
  if(!source.includes(signature)) throw Error('Update measurement for '+name)
  const wrap=name==='contactField'?
    'const t=performance.now(); const result=original(...args); globalThis.hairBenchmarkTimers.fieldMs+=performance.now()-t; return result':
    'const result=original(...args), step=result.step; result.step=(...x)=>{const t=performance.now(); step(...x); globalThis.hairBenchmarkTimers.physicsMs+=performance.now()-t}; return result'
  return {...loaded,source:source.replace(signature,'function original(')+'\nexport function '+name+'(...args){'+wrap+'}\n'}
}})
const {hairStudio}=await import('../../src/hair-studio/index.js')
const {previewHair,fitLoopJoin}=await import('../../src/hair-studio/preview.js')
hook.deregister()
const path=process.argv[2]
assert.ok(path,'Provide a .hair file to measure')
const files = unzipSync(readFileSync(path==='-'?0:path))
const {groom:settings,color} = JSON.parse(strFromU8(files['style.json']))
const body = await rig()
const head = {anchor:body.anchor,scale:1}
const model = {positions:body.anchor,head}
const scene = hairStudio(body,new Group())
globalThis.cancelAnimationFrame ??= () => {}
scene.attach('measurement',files['wig.bin'])
const start = performance.now()
scene.update(model,{hair:'studio',hairColor:color,groom:settings})
const fitMs = performance.now()-start
const {out,ids,times} = scene.view.fibers
const groom = {settings,src:scene.asset.src,rest:scene.styled.out,fibers:{out,ids,times}}
const size = Math.ceil(ids.length*N/1024)*4096
const samples = Array.from({length:50},(_,i)=>{
  const p = body.anchor.slice()
  const dx = 0.015*Math.sin(i*2*Math.PI/50)
  for(let j=0;j<p.length;j+=3)p[j]+=dx
  return {id:0,positions:[p,head.anchor],contactSize:size}
})
console.log({cpu:cpus()[0].model,node:process.version,path,fitMs,stats:scene.stats,points:out.length/3})
function run(){
  timers.fieldMs=timers.physicsMs=0
  const t0=performance.now()
  const advance=previewHair(body,head,groom,10)
  let setupMs=performance.now()-t0,advanceMs=0,contactsMs=0,pairs=0
  for(let i=-8;i<50;i++){
    const s=samples[(i+50)%50]
    const t=performance.now()
    const motion=advance({positions:s.positions[0],head},i/10)
    const t1=performance.now()
    advanceMs+=t1-t
    if(i<0)continue
    s.motion=motion
    s.contact=advance.contacts(groom.fibers)
    contactsMs+=performance.now()-t1
    pairs+=s.contact.length/2
  }
  const t2=performance.now()
  const {physicsMs,fieldMs}=timers
  if(!physicsMs||!fieldMs)throw Error('Missing measurement hooks')
  fitLoopJoin({body,groom},samples,[{meshes:[]}],3)
  const end=performance.now()
  const touched=new Set()
  for(const list of [...samples.map(s=>s.contact),...samples.at(-1).joinContacts.filter(Boolean)]){
    for(let j=0;j<list.length;j+=2)touched.add(list[j])
  }
  const buf=new Uint8Array(size)
  const t3=performance.now()
  for(let i=0;i<150;i++){
    const k=Math.floor(i/3)
    blendContacts(buf,samples[k].contact,samples[(k+1)%50].contact,(i%3)/3)
  }
  return {setupMs,advanceMs,physicsMs,fieldMs,contactsMs,seamMs:end-t2,hairMs:end-t0,meanPairs:pairs/50,unionPoints:touched.size,blend150Ms:performance.now()-t3}
}
const warmup=run()
const runs=Array.from({length:3},run)
const medians=Object.fromEntries(Object.keys(warmup).map(k=>[k,runs.map(r=>r[k]).sort((a,b)=>a-b)[1]]))
console.log(JSON.stringify({warmup,runs,medians},null,2))
// Storage experiment outside the timing loop. Preserve the original point ID
// order for the sparse merge. Test the two explicit seam entries as well.
const seam=samples.at(-1).joinContacts
const lists=[...samples.map(s=>s.contact), ...seam.filter(Boolean)]
const used=new Uint8Array(ids.length*N)
for(const list of lists)for(let i=0;i<list.length;i+=2)used[list[i]]=1
const slots=new Uint32Array(used.length)
let count=0
for(let i=0;i<used.length;i++)if(used[i])slots[i]=++count
const remap=new Map(lists.map(list=>[list,list.map((v,i)=>i%2?v:slots[v]-1)]))
const reference=new Uint8Array(size), expanded=reference.slice().fill(128)
const compact=new Uint8Array(Math.ceil(count/1024)*4096)
for(let i=0;i<150;i++){
  const k=Math.floor(i/3),sub=i%3,join=k===49&&sub?seam[sub]:null
  const a=join??samples[k].contact,b=join??samples[(k+1)%50].contact,t=join?0:sub/3
  blendContacts(reference,a,b,t)
  blendContacts(compact,remap.get(a),remap.get(b),t)
  for(let j=0;j<slots.length;j++)if(slots[j]){
    const offset=4*(slots[j]-1)
    for(let d=0;d<4;d++)expanded[4*j+d]=compact[offset+d]
  }
  assert.deepEqual(expanded,reference)
}
console.log({matchingFrames:150,originalBytes:size,compactBytes:compact.length,staticSlotBytes:slots.byteLength})
scene.dispose()
