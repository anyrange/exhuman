import {test} from 'node:test'
import assert from 'node:assert/strict'
import {mkdtemp,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createService} from '../../services/hair-studio.mjs'
import {cutBounds,cutSource} from '../../src/hair-studio/trim.js'
import {N,stride} from '../../src/hair-studio/curves.js'

test('portrait design requests a visible face and complete haircut, with only the optional reference',async()=>{
  const dir=await mkdtemp(join(tmpdir(),'portrait-workflow-'))
  const requests=[]
  try{
    const service=createService({GEMINI_API_KEY:'fake'},dir,async(url,opts)=>{
      assert.match(url,/gemini-nano-banana-3:generateContent$/)
      const request=JSON.parse(opts.body)
      assert.equal(request.generationConfig.imageConfig.aspectRatio,'1:1')
      requests.push(request.contents[0].parts)
      return Response.json({candidates:[{content:{parts:[{inlineData:{mimeType:'image/jpeg',data:'aGFpcg=='}}]}}]})
    })
    for(const reference of [undefined,'data:image/png;base64,Ym9i']){
      const input={requestId:crypto.randomUUID(),portrait:true,prompt:'Bob with a middle part',variant:1,reference}
      const result=await service.submit('concept',input)
      assert.equal(result.image,'data:image/jpeg;base64,aGFpcg==')
      await service.submit('concept',input)
      const parts=requests.at(-1)
      assert.equal(parts.length,reference?2:1)
      if(reference)assert.deepEqual(parts[0].inlineData,{mimeType:'image/png',data:'Ym9i'})
      const text=parts.at(-1).text
      assert.match(text,/Bob with a middle part/)
      assert.match(text,/eyes, nose, mouth and chin clearly visible/)
      assert.match(text,/crown to every tip/)
      assert.doesNotMatch(text,/blank bust|isolated wig only|invisible head form/i)
    }
    assert.equal(requests.length,2)
  }finally{await rm(dir,{recursive:true,force:true})}
})

test('source trim stops at first crossing, preserves knots, and resets without changing the original',()=>{
  const fibers=new Float32Array(2*stride)
  for(let j=0;j<N;j++){
    fibers.set([j*.001,1.63-j*.014,.04],3*j)
    fibers.set([.02,1.64-j*.003,.03],stride+3*j)
  }
  fibers[stride-2]=1.6
  const original=fibers.slice()
  const asset={fibers,src:fibers.slice(0,stride),links:new Uint16Array([0,0]),follicleIds:new Uint32Array([745,38])}
  const result=cutSource(asset,{endHeight:1500})
  assert(cutBounds(asset).max<1630)
  assert.deepEqual(result.fibers.slice(0,3),fibers.slice(0,3))
  assert.deepEqual(result.fibers.slice(stride),fibers.slice(stride))
  assert.deepEqual(result.src,result.fibers.slice(0,stride))
  assert.equal(result.src[stride-2],1.5)
  for(let j=0;j<10;j++)assert(result.src.includes(fibers[j*3+1]))
  const options={endHeight:1500,tipVariation:8}
  const varied=cutSource(asset,options)
  assert.notEqual(varied.src[stride-2],1.5)
  assert(Math.abs(varied.src[stride-2]-1.5)<=.008)
  assert.deepEqual(cutSource(asset,options),varied)
  assert.deepEqual(cutSource(asset,{}).fibers,original)
  assert.deepEqual(asset.fibers,original)
})
