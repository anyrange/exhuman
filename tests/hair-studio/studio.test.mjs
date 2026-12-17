import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtemp,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {cuts,preset,settings,style,children,stride,N,validateGroom} from '../../src/hair-studio/curves.js'
import {simulate,dt,shakeForce} from '../../src/hair-studio/dynamics.js'
import {createService} from '../../services/hair-studio.mjs'
import {decodeAsset,encodeAsset} from '../../src/hair-studio/import.js'
import {example} from '../../src/hair-studio/example.js'

test('every cut has stable guide IDs, finite fibers and pinned roots during movement',()=>{
  for(const cut of Object.keys(cuts)){
    const base=preset(cut),s=settings(cut)
    const roots=base.src.filter((v,i)=>i%stride<3)
    const result=style(base,s,roots),a=children(base,result,s,1000)
    assert.ok(a.out.every(Number.isFinite))
    assert.deepEqual(a.out,children(base,result,s,1000).out)
    const sim=simulate(result,s)
    for(let j=0;j<32;j++)sim.step(dt*j,shakeForce(dt*j))
    assert.notDeepEqual(sim.p,result.out)
    assert.ok(sim.p.every(x=>Number.isFinite(x)&&Math.abs(x)<3))
    assert.deepEqual(sim.p.filter((v,i)=>i%stride<3),roots)
  }
})

test('comb edits are local and reversible and motion respects pinning',()=>{
  const base=preset('waves'),s=settings(),roots=base.src.filter((v,i)=>i%stride<3)
  const original=style(base,s,roots)
  s.edits.push({op:'Comb',t:.8,delta:[.01,0,0],hits:[[1,1]]})
  const combed=style(base,s,roots)
  assert.deepEqual(combed.out.slice(2*stride),original.out.slice(2*stride))
  assert.notDeepEqual(combed.out,original.out)
  s.edits.pop()
  assert.deepEqual(style(base,s,roots),original)
  s.edits.push({op:'Pin',t:.3,delta:[0,0,0],hits:[[0,1]]})
  assert.ok(style(base,s,roots).holds[0]>.95)
})

test('bad archive counts, missing wigs and malformed brush strokes are rejected',()=>{
  const g=settings()
  validateGroom(g,false)
  assert.throws(()=>validateGroom({...g,density:50000000},false))
  assert.throws(()=>validateGroom({...g,cut:'custom'},false))
  assert.throws(()=>validateGroom({...g,edits:[{op:'Comb'}]},false))
})

test('compact wig asset round-trips and invalid triangle references fail',()=>{
  const wig=example()
  assert.deepEqual(decodeAsset(encodeAsset(wig)),wig)
  wig.indices[0]=999999
  assert.throws(()=>decodeAsset(encodeAsset(wig)))
})

test('paid stages are separate, duplicate requests are deduplicated and poll retrieves geometry',async()=>{
  const dir=await mkdtemp(join(tmpdir(),'forma-hair-'))
  try{
    const requests=[]
    const fetcher=async(url,opts)=>{
      const path=new URL(url).pathname
      requests.push(path)
      if(path.includes('generateContent')){
        assert.match(path,/global.*gemini-nano-banana-3/)
        return Response.json({candidates:[{content:{parts:[{inlineData:{mimeType:'image/png',data:'d2ln'}}]}}]})
      }
      if(path==='/v3/files'){assert.equal(await opts.body.get('file').text(),'wig');return Response.json({data:{file_token:'file_one'}})}
      if(path==='/v3/generation/image-to-model'){
        const data=JSON.parse(opts.body)
        assert.equal(data.input,'file_one');assert.equal(data.texture,false);assert.equal(data.pbr,false)
        return Response.json({data:{task_id:'task-12345'}})
      }
      if(path.startsWith('/v3/tasks/'))return Response.json({data:{status:'success',output:{model_url:'https://cdn.invalid/sample.glb'}}})
      if(path==='/sample.glb')return new Response('glTFsample')
      throw Error('Unexpected request')
    }
    const env={FORMA_GOOGLE_PROJECT:'test',FORMA_GOOGLE_TOKEN:'fixture',TRIPO_API_KEY:'fixture'}
    const service=createService(env,dir,fetcher)
    const result=await service.submit('concept',{requestId:crypto.randomUUID(),variant:1,prompt:'test'})
    assert.equal(requests.length,1)
    const payload={requestId:crypto.randomUUID(),image:result.image}
    const [a,b]=await Promise.all([service.submit('shape',payload),service.submit('shape',payload)])
    assert.deepEqual(a,b)
    assert.deepEqual(a,await createService(env,dir,fetcher).submit('shape',payload))
    assert.equal(requests.length,3)
    assert.equal((await service.poll(a.task)).toString(),'glTFsample')
    assert.equal(requests.length,5)
  }finally{await rm(dir,{recursive:true,force:true})}
})

test('AI Studio key stays in the request header, and zero quota is actionable',async()=>{
  const dir=await mkdtemp(join(tmpdir(),'forma-gemini-'))
  const key='private-key-fixture'
  try{
    let calls=0
    const service=createService({GEMINI_API_KEY:key},dir,async(url,opts)=>{
      assert.equal(url,'https://generativelanguage.googleapis.com/v1beta/models/gemini-nano-banana-3:generateContent')
      assert.equal(opts.headers['x-goog-api-key'],key)
      assert.equal(opts.headers.Authorization,undefined)
      assert.ok(!opts.body.includes(key))
      calls++
      if(calls===1)return Response.json({error:{message:'quota exceeded, limit: 0, model: gemini-nano-banana-3'}},{status:429})
      if(calls===2)return Response.json({error:{message:'invalid credential '+key}},{status:403})
      return Response.json({candidates:[{content:{parts:[{inlineData:{mimeType:'image/png',data:'d2ln'}}]}}]})
    })
    assert.equal(service.status.concept,true)
    assert.ok(!JSON.stringify(service.status).includes(key))
    const run=()=>service.submit('concept',{prompt:'waves',variant:0,requestId:crypto.randomUUID()})
    await assert.rejects(run(),/zero Nano Banana 3 quota/)
    await assert.rejects(run(),e=>!e.message.includes(key)&&e.message.includes('[redacted]'))
    assert.equal((await run()).image,'data:image/png;base64,d2ln')
  }finally{await rm(dir,{recursive:true,force:true})}
})

test('Nano Banana receives the reference and prompt together, with the bust as a separate image',async()=>{
  const dir=await mkdtemp(join(tmpdir(),'forma-hair-reference-'))
  try{
    const requests=[]
    const service=createService({GEMINI_API_KEY:'fixture'},dir,async(url,options)=>{
      assert.match(url,/gemini-nano-banana-3:generateContent$/)
      requests.push(JSON.parse(options.body).contents[0].parts)
      return Response.json({candidates:[{content:{parts:[{inlineData:{mimeType:'image/png',data:'d2ln'}}]}}]})
    })
    const reference='data:image/jpeg;base64,cGhvdG8=',prompt='Keep the fringe but shorten the sides'
    for(const key of ['lime',undefined]){
      await service.submit('concept',{requestId:crypto.randomUUID(),prompt,reference,variant:0,key})
      const parts=requests.at(-1)
      assert.deepEqual(parts[0].inlineData,{mimeType:'image/jpeg',data:'cGhvdG8='})
      assert.ok(parts.at(-1).text.includes(prompt))
      assert.equal(parts.length,key?3:2)
      if(key){
        assert.equal(parts[1].inlineData.mimeType,'image/png')
        assert.match(parts.at(-1).text,/Image 1 is the style reference/)
      }
    }
    assert.equal(requests.length,2)
  }finally{await rm(dir,{recursive:true,force:true})}
})
