import {test} from 'node:test'
import assert from 'node:assert/strict'
import {sittingCache,packStreamHair} from '../../src/motion/sitting-store.js'
import {savePreview,loadPreview,loadPatternBase,splitPreview,loadLockClip,loadLockClipChannels} from '../../src/motion/preview-store.js'
import {supportBytes} from '../../src/hair-studio/locks/support.js'
import {motionSettings} from '../../src/motion/preview-rest-settings.js'
import {streamSitting} from '../../src/motion/sitting-stream.js'
import {buildFrames} from '../../src/hair-studio/locks/frames.js'

// Each operation is isolated from the editor and its browser storage.
// Simulate IDB's clone on read and write, including nested typed arrays.
function database(t){
  const pages=new Map(),sizes=new Map()
  const key=k=>JSON.stringify(k)
  const read=value=>{
    const request={result:structuredClone(value)}
    queueMicrotask(()=>request.onsuccess?.())
    return request
  }
  const db={close(){},transaction(){
    const tx={objectStore(name){
      const store=name==='pages'||name==='frames'?pages:sizes
      return {
        get:k=>read(store.get(key(k))),
        getAll:range=>{
          if(!range)return read([...store.values()])
          const [actor,track,start]=range.lower
          return read(Array.from({length:range.upper[2]-start+1},(_,i)=>
            store.get(key([actor,track,start+i]))).filter(Boolean))
        },
        put:(v,k)=>store.set(key(k),structuredClone(v)),
        delete:k=>store.delete(key(k))
      }
    }}
    setImmediate(()=>tx.oncomplete())
    return tx
  }}
  globalThis.indexedDB={open(){
    const request={result:db}
    queueMicrotask(()=>request.onsuccess())
    return request
  }}
  t.after(()=>{delete globalThis.indexedDB})
  return {pages,sizes}
}

function section(v,anchored=true){
  const samples=[{positions:[Float32Array.of(.4,1,.5)],motion:new Float32Array(96).fill(v),support:Uint8Array.of(v)}]
  return {samples,layouts:[{}],checkpoint:{anchored,value:v},packedMotion:packStreamHair({samples})}
}

test('a pattern edit restores raw attachments without inheriting the previous hair or generation',async t=>{
  const {pages}=database(t)
  const items=[{id:'sweater'},{id:'skirt',pattern:{}}]
  const layouts=[{meshes:items.map(({id})=>({id}))}]
  const samples=[0,1].map(i=>({
    ...section(i).samples[0],id:0,positions:Array.from({length:8},()=>Float32Array.of(7,8,9)),
    attachments:[null,Float32Array.of(i,2,3)],support:new Uint8Array(supportBytes)
  }))
  await savePreview('first',{samples,layouts,patternKey:'cut',face:{}},'hair',packStreamHair({samples}))
  const base=await loadPatternBase('cut',2,items)
  assert.ok(!base.generation&&!base.restored)
  assert.ok(base.samples.every(s=>!s.motion&&!s.support))
  assert.deepEqual(base.samples[1].attachments[1],Float32Array.of(1,2,3))
  base.samples[1].positions[7][0]=42
  assert.equal((await loadPreview('first',2)).samples[1].positions[7][0],7)
  assert.equal(await loadPatternBase('different',2,items),undefined)
  assert.equal(await loadPatternBase('cut',3,items),undefined)
  delete pages.get(JSON.stringify(['first',0])).attachments
  assert.equal(await loadPatternBase('cut',2,items),undefined)
})

test('game clips read all channels from the same generation and retain motion-only access',async t=>{
  const {pages}=database(t)
  globalThis.IDBKeyRange={bound:(lower,upper)=>({lower,upper})}
  t.after(()=>{delete globalThis.IDBKeyRange})
  const samples=[0,1].map(i=>({...section(i).samples[0],fan:new Uint8Array(24).fill(i*255),
    support:new Uint8Array(supportBytes).fill(128+i)}))
  const packets=packStreamHair({samples})
  const generation=await savePreview('actor',{samples,layouts:[{}],face:{}},'fit',packets)
  const receipt={key:'actor',trackKey:'fit',keys:2,generation}
  const clip=await loadLockClipChannels(receipt,96)
  for(const k of ['motion','fan','support'])assert.deepEqual(clip[k],samples.map(s=>s[k]))
  assert.deepEqual(await loadLockClip(receipt,96),clip.motion)
  assert.equal(await loadLockClipChannels({...receipt,generation:'stale'},96),null)
  assert.equal(await loadLockClipChannels(receipt,192),null)
  const frame=i=>pages.get(JSON.stringify(['actor','fit',i]))
  delete frame(1).fan
  assert.equal(await loadLockClipChannels(receipt,96),null)
  delete frame(0).fan
  const legacy=await loadLockClipChannels(receipt,96)
  assert.equal(legacy.fan,undefined)
  assert.deepEqual(legacy.motion,clip.motion)
  assert.deepEqual(legacy.support,clip.support)
  frame(0).support=new Uint8Array(supportBytes-1)
  assert.equal(await loadLockClipChannels(receipt,96),null)
})

test('fan bytes stay on the lock track and a bad key only invalidates hair',async t=>{
  const {pages}=database(t)
  const samples=[0,255].map(v=>({
    ...section(v/255).samples[0],id:0,positions:Array.from({length:6},()=>new Float32Array(3)),
    support:new Uint8Array(supportBytes),fan:new Uint8Array(24).fill(v)
  }))
  const packets=packStreamHair({samples})
  const key='body',hair='lock',layouts=[{meshes:[]}]
  const {base}=splitPreview(samples,hair,packets)
  assert.ok(base.every(s=>!('fan' in s)))
  assert.deepEqual(splitPreview(samples).base,base)
  for(const fan of [undefined,null,new Uint8Array(23),new Int8Array(24)]){
    assert.throws(()=>splitPreview([samples[0],{...samples[1],fan}],hair,packets),/fan/)
  }
  await savePreview(key,{samples,layouts,face:{}},hair,packets)
  const restored=await loadPreview(key,2,hair)
  assert.equal(restored.restored,true)
  assert.deepEqual(restored.samples.map(s=>s.fan),samples.map(s=>s.fan))
  assert.ok((await loadPreview(key,2)).samples.every(s=>!('fan' in s)))
  pages.get(JSON.stringify([key,hair,1])).fan=new Uint8Array(25)
  const invalid=await loadPreview(key,2,hair)
  assert.equal(invalid.restored,false)
  assert.ok(invalid.samples.every(s=>!s.motion&&!s.fan))
})

test('stream pages restore fan with its matching hairstyle only',async t=>{
  const {pages}=database(t)
  const data=section(1),track=sittingCache('actor','locks')
  const fan=data.samples[0].fan=new Uint8Array(24).fill(97)
  await track.write(0,data)
  assert.deepEqual((await track.read(0)).samples[0].fan,fan)
  assert.ok(!('fan' in (await track.read(0,false)).samples[0]))
  const row=pages.get(JSON.stringify(['actor',0,'hair','locks']))
  row.fan[0]=new Uint8Array(23)
  const stale=await track.read(0)
  assert.ok(stale.bodyCached&&!stale.checkpoint&&!stale.samples[0].fan&&!stale.samples[0].motion)
  data.samples[0].fan=new Float32Array(24)
  await assert.rejects(track.write(1,data),/fan/)
})

test('saving a cut under a new name or library id preserves the motion key',()=>{
  const settings={wind:40,edits:[],renderMode:'hybrid'}
  const saved={...settings,title:'Cascade',libraryId:'a',recentId:'z'}
  assert.deepEqual(motionSettings(settings),motionSettings(saved))
  assert.notDeepEqual(motionSettings(settings),motionSettings({...saved,wind:11}))
})

test('two takes of the same dressed actor retain independent tracks and checkpoints',async t=>{
  const {pages}=database(t)
  const a=sittingCache('actor','a'),b=sittingCache('actor','b')
  const ra=await a.write(0,section(1),true)
  const body=await b.read(0)
  assert.ok(body.bodyCached&&!body.checkpoint&&!body.samples[0].motion)
  assert.equal((await b.coverage()).size,0)
  assert.ok(b.reusable>0&&b.reusable<ra.bytes)
  const rb=await b.write(0,{...section(2),bodyCached:true},true)
  assert.equal(pages.size,3)
  for(const [cache,result,value] of [[a,ra,1],[b,rb,2]]){
    assert.equal((await cache.coverage(true)).get(0),result.bytes)
    assert.equal(cache.reusable,result.bytes)
    assert.equal((await cache.checkpoint(0)).value,value)
    const stored=await cache.read(0)
    assert.equal(stored.samples[0].motion[3],value)
    assert.equal(stored.samples[0].support[0],value)
  }
  await a.write(0,section(3,false))
  assert.equal((await a.checkpoint(0)).value,1)
  await a.write(0,section(4),true,true)
  assert.equal((await a.checkpoint(0)).value,4)
  assert.equal(await b.checkpoint(0),undefined)
  assert.equal((await b.coverage()).size,0)
  assert.equal(pages.size,2)
})

test('a full take keeps the active track and body within its cache budget',async t=>{
  const {pages}=database(t)
  const a=sittingCache('actor','a')
  const {bytes}=await a.write(0,section(1),true)
  const b=sittingCache('actor','b',bytes)
  assert.ok(await b.write(0,section(2),true))
  assert.equal((await a.coverage()).size,0)
  assert.equal((await b.coverage(true)).get(0),bytes)
  assert.equal(await b.write(1,section(3),true),undefined)
  assert.equal((await b.checkpoint(0)).value,2)
  assert.deepEqual((await b.write(1,section(3,false))).trimmed,[0])
  assert.equal((await b.coverage(true)).size,0)
  assert.equal((await b.coverage()).get(1),bytes)
  assert.equal(pages.size,2)
})

test('a stale checkpoint directory recovers the missing prefix before publishing a full take',{timeout:5000},async t=>{
  const {pages,sizes}=database(t)
  const anchor=new Float32Array(16000*3),landmarks=[9958,15954,2949,2970]
  for(const [i,id] of landmarks.entries())anchor.set([[.1,1.61,0],[-.1,1.61,0],[0,1.75,0],[0,1.5,0]][i],3*id)
  const out=new Float32Array(72)
  for(let j=0;j<24;j++)out.set([.123,1.715-.012*j,.016],3*j)
  const frames=buildFrames({out,ids:[0],holds:[.28],zones:[2],cut:'custom'},{groups:[[0]],representatives:[0]})
  const empty=new Float32Array(0)
  const input={
    body:{anchor,triangles:new Uint16Array()},model:{rest:{headProjection:[]},restPositions:anchor,
      head:{anchor,teeth:empty,lashes:empty,eyeLeft:empty,eyeRight:empty,raw:empty}},
    groom:{settings:{wind:9},lockKey:'test',rig:{frames,parent:new Uint16Array(1),parentCount:1}},
    fullTake:true,take:{fps:30,stride:3,count:49,length:1.6},state:{},startTime:1.55
  }
  let solves=0
  globalThis.Worker=class{
    terminate(){}
    postMessage({start,end}){
      solves++
      const layout={meshes:[]}
      const samples=Array.from({length:end-start+1},()=>({positions:[anchor.slice(),anchor.slice()],layout}))
      queueMicrotask(()=>this.onmessage({data:{samples}}))
    }
  }
  t.after(()=>{delete globalThis.Worker;delete globalThis.self})
  async function run(){
    const {promise,resolve,reject}=Promise.withResolvers()
    globalThis.self={postMessage(data){
      if(data.error)reject(Error(data.stack||data.error))
      if(data.ready)resolve(data)
    }}
    await streamSitting(input)
    return promise
  }
  assert.equal((await run()).coverage.done,2)
  assert.equal(solves,2)
  const [first,last]=[...sizes.values()].sort((a,b)=>a.id-b.id)
  const firstKey=JSON.stringify([first.key,0,'hair',first.tracks[0].key])
  const lastKey=JSON.stringify([last.key,1,'hair',last.tracks[0].key])
  const original=pages.get(lastKey).checkpoint
  // The first page was evicted after scanning the directory. Its neighbor
  // requires new hair. Both actor pages should survive the repair.
  pages.delete(firstKey)
  pages.delete(lastKey)
  last.tracks=[]
  last.bytes=last.bodyBytes
  assert.equal((await run()).coverage.done,2)
  assert.equal(solves,2)
  assert.equal(pages.get(firstKey).checkpoint.anchored,true)
  assert.deepEqual(pages.get(lastKey).checkpoint,original)
})
