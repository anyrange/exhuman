import {test} from 'node:test'
import assert from 'node:assert/strict'
import {fitSafeHair,portraitChoice} from '../../src/hair-studio/safe-hair.js'
import {N,stride,guides,settings,validateGroom,accentMask} from '../../src/hair-studio/curves.js'
import {scalpOrigin} from '../../src/hair-studio/scalp-field.js'
import {fitDefaults,encodeAsset} from '../../src/hair-studio/import.js'
import {motionSettings} from '../../src/motion/preview-rest-settings.js'
import {readPortraitPigment,maxPigmentBytes} from '../../src/platform/portrait-pigment.js'
import {readStyle} from '../../src/hair-studio/bake.js'
import {includeHairNotice} from '../../src/hair-studio/export-terms.js'
import {strFromU8,strToU8,zipSync} from 'fflate'

// Source in mm, with roots on a spherical cap after registration.
function sample(n,t){
  const buffer=new ArrayBuffer(16+n*(4+t*12))
  new Uint32Array(buffer,0,4).set([n,t,0x05219a,0x31464853])
  const ids=new Uint32Array(buffer,16,n),points=new Float32Array(buffer,16+n*4)
  for(let i=0;i<n;i++){
    ids[i]=(i*31+27)%32768
    const y=24+70*(i%113)/112,r=Math.sqrt(10000-y*y)
    const x=r*Math.sin(i*2.4),z=r*Math.cos(i*2.4)
    for(let j=0;j<t;j++){
      const k=(i*t+j)*3,u=j/(t-1)
      points[k]=(x+30*u)/.85
      points[k+1]=(y+35+20*u*u)/.85
      points[k+2]=(z-20+15*Math.sin(u*6))/.85
    }
  }
  return {buffer,ids,points}
}
const radius=()=>100
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-6,`${a} expected ${b}`)

test('SAFE-Hair retains real follicles and guides, skipping a chord through the ear',()=>{
  const {buffer,ids,points}=sample(20001,N)
  // Both endpoints clear the ear, but the segment goes through its centre.
  const crossing=37
  points.set([79/.85,55/.85,-28/.85,79/.85,-31/.85,-28/.85],crossing*stride+36)
  const {data,color,mapping}=fitSafeHair(buffer,radius)
  assert.equal(data.strandOnly,true)
  assert.equal(data.positions,undefined)
  assert.equal(data.indices,undefined)
  assert.equal(color,'#05219a')
  near(mapping.originY,1575)
  near(mapping.scaleY,.85)
  const {src,links,fibers,follicleIds}=data
  assert.equal(src.length,guides*stride)
  assert.equal(fibers.length,20000*stride)
  assert.equal(links.length,20000)
  assert.equal(new Set(links).size,guides)
  assert.deepEqual(follicleIds,ids.filter((_,i)=>i!==crossing))
  const represented=new Set()
  for(let i=0;i<links.length;i++){
    const k=i*stride,g=links[i]*stride
    if(!represented.has(g)&&src.subarray(g,g+stride).every((v,j)=>v===fibers[k+j]))represented.add(g)
    near(Math.hypot(...scalpOrigin.map((v,d)=>fibers[k+d]-v)),.1)
    const tip=(i+(i>=crossing?1:0))*stride+stride-2
    near(fibers[k+stride-2],(mapping.originY+mapping.scaleY*points[tip])*.001)
  }
  assert.equal(represented.size,guides)
})

test('sparse SAFE-Hair results repeat deterministically and preserve the source curve parameter',()=>{
  const t=64,larger=()=>120
  const {buffer,ids,points}=sample(guides,t)
  const padded=new Uint8Array(buffer.byteLength+2)
  padded.set(new Uint8Array(buffer),1)
  const {data,mapping}=fitSafeHair(padded.subarray(1,-1),larger)
  near(mapping.scaleY,1.02)
  near(mapping.originY,1568)
  assert.deepEqual(data,fitSafeHair(buffer,larger).data)
  assert.deepEqual(padded.subarray(1,-1),new Uint8Array(buffer))
  assert.equal(data.follicleIds.length,20000)
  assert.equal(new Set(data.links).size,guides)
  for(let i=0;i<20000;i++){
    const row=Math.floor(i*guides/20000)
    assert.equal(data.follicleIds[i],ids[row])
    if(i&&data.follicleIds[i-1]===ids[row])continue
    for(let j=0;j<N;j++){
      const f=j*(t-1)/(N-1),k=Math.min(t-2,Math.floor(f)),w=f-k
      const a=(row*t+k)*3+2
      near(data.fibers[i*stride+j*3+2],(1.02*(points[a]*(1-w)+points[a+3]*w)+34)*.001)
    }
  }
})

test('invalid SAFE-Hair payloads fail before fitting, including corruption in unsampled knots',()=>{
  const {buffer,ids,points}=sample(guides,64)
  const header=new Uint32Array(buffer,0,4)
  const reject=input=>assert.throws(()=>fitSafeHair(input,()=>assert.fail('unexpected scalp lookup')),/SAFE-Hair/)
  for(const bad of [null,buffer.slice(0,15),buffer.slice(0,-1),new ArrayBuffer(buffer.byteLength+4)])reject(bad)
  for(const [array,i,value] of [[header,0,guides-1],[header,0,32769],[header,1,1],[header,1,65],
    [header,2,0x1000000],[header,3,0],[ids,0,ids[1]],[ids,0,32768],
    [points,4,NaN],[points,points.length-1,Infinity],[points,7,-5001]]){
    const original=array[i]
    array[i]=value
    reject(buffer)
    array[i]=original
  }
  points.fill(0,0,3*64)
  reject(buffer)
})

// A synthetic local result with two-byte color observations, indexed by
// source ordinal. The deliberately scrambled follicle IDs are unrelated.
function suffix(n){
  const bytes=new Uint8Array(20+2*n)
  new Uint32Array(bytes.buffer,0,4).set([0x31474950,0xe5cfbe,0x33261b,0x886648])
  new DataView(bytes.buffer).setUint16(16,n,true)
  bytes.set([18,24],18)
  for(let i=0;i<n;i++)bytes.set([18,i%3?1:255],20+2*i)
  return bytes
}

test('the negotiated palette survives ear exclusion, grouping, review and .hair roundtrip',()=>{
  const n=20001,t=48,crossing=37
  const {buffer,points,ids}=sample(n,t)
  for(let j=20;j<=30;j++)points.set([79/.85,(j<25?55:-31)/.85,-28/.85],(crossing*t+j)*3)
  const raw=fitSafeHair(buffer,radius)
  assert.equal(raw.pigment,undefined)
  assert.equal(portraitChoice({},raw.color,raw.pigment),undefined)
  assert.deepEqual(raw.data.follicleIds,ids.filter((_,i)=>i!==crossing))
  const tail=suffix(n)
  const groups=Array.from({length:guides},()=>[])
  for(let i=0;i<raw.data.links.length;i++){
    const guide=raw.data.links[i],ordinal=i>=crossing?i+1:i
    const mm=guide%6===0?4:guide%6===1?32:guide===2?65:18
    const tint=guide%6===0?128:guide%6===1?255:1
    groups[guide].push([mm,tint])
    tail.set([mm,tint],20+2*ordinal)
  }
  const padded=new Uint8Array(buffer.byteLength+tail.length+2)
  padded.set(new Uint8Array(buffer),1)
  padded.set(tail,buffer.byteLength+1)
  const full=padded.subarray(1,-1)
  const {data,mapping,color,pigment}=fitSafeHair(full,radius)
  assert.deepEqual(full.slice(buffer.byteLength),tail)
  assert.deepEqual(encodeAsset(data),encodeAsset(raw.data))
  assert.deepEqual(mapping,raw.mapping)
  assert.equal(color,raw.color)
  const groom={...settings('custom'),fit:{...fitDefaults,follow:false},strandOnly:true,pending:false,
    renderMode:'strands',density:20000,edgeHeight:1425}
  const original=structuredClone(groom),draft={groom,color}
  const choice=portraitChoice(groom,color,pigment)
  assert.equal(choice.enabled,false)
  assert.equal(choice.lowlights,true)
  assert.deepEqual(groom,original)
  draft.color='#123456'
  choice.select(draft,true)
  assert.equal(choice.enabled,true)
  assert.equal(draft.color,'#e5cfbe')
  validateGroom(groom,true)
  assert.deepEqual(motionSettings(groom),motionSettings(original))
  assert.equal(groom.roots,0)
  assert.equal(groom.tips,0)
  assert.equal(groom.rootColor,'#33261b')
  assert.equal(groom.rootLength,15)
  assert.equal(groom.rootFeather,20)
  assert.equal(groom.accent,'#886648')
  const tint=accentMask(groom)
  assert.equal(groom.edits.length,1)
  for(let i=0;i<guides;i++){
    const count=groups[i].length
    const delta=i%6===0?-12:i%6===1?12:i===2?16:0
    assert.equal(groom.rootOffsets[i],count>=3?delta:0)
    assert.equal(tint[i],count>=3?[.5,1,0,0,0,0][i%6]:0)
  }
  const files={'style.json':strToU8(JSON.stringify({version:1,color:draft.color,groom})),
    'wig.bin':new Uint8Array(encodeAsset(data))}
  includeHairNotice(files,groom,data)
  assert.match(strFromU8(files['TERMS.txt']),/SAFE-Hair.*Internal noncommercial research/)
  const style=readStyle(zipSync(files,{level:0}))
  assert.deepEqual(style.groom,groom)
  assert.equal(style.color,draft.color)
  assert.deepEqual(style.asset,files['wig.bin'])
  draft.color='#234567'
  groom.tipVariation=3
  choice.select(draft,false)
  assert.equal(draft.color,'#123456')
  assert.deepEqual(groom,{...original,tipVariation:3})
  choice.select(draft,true)
  assert.equal(draft.color,'#234567')
  assert.deepEqual(groom,{...style.groom,tipVariation:3})
  assert.equal(style.groom.tipVariation,undefined)
})

test('repeated color choices preserve earlier shape edits and leave the proposal reusable',()=>{
  const comb={op:'Comb',t:.5,delta:[.01,0,0],hits:[[1,.5]]}
  const tint={op:'Tint',t:.5,delta:[0,0,0],hits:[[2,.8]]}
  const original={...settings(),edits:[comb]}
  const draft={color:'#123456',groom:structuredClone(original)}
  const suggestion={color:'#ccbb99',groom:{accent:'#771133',edits:[tint],strandDetail:true}}
  const choice=portraitChoice(draft.groom,draft.color,suggestion)
  for(const enabled of [true,false,true,false]){
    choice.select(draft,enabled)
    assert.deepEqual(draft.groom.edits,enabled?[comb,tint]:[comb])
    assert.deepEqual(motionSettings(draft.groom),motionSettings(original))
    assert.deepEqual(suggestion.groom.edits,[tint])
  }
  assert.deepEqual(draft.groom,original)
})

test('duplicate followers cannot create their own lowlights or root variation',()=>{
  const {buffer}=sample(guides,64),tail=suffix(guides)
  tail[20]=65
  const payload=new Uint8Array(buffer.byteLength+tail.length)
  payload.set(new Uint8Array(buffer))
  payload.set(tail,buffer.byteLength)
  const {pigment}=fitSafeHair(payload,()=>120)
  assert.deepEqual(pigment,{color:'#e5cfbe',groom:{strandDetail:true,roots:0,tips:0,rootColor:'#33261b',rootLength:18,rootFeather:24}})
})

test('optional PIG1 is exact, bounded and rejected before registration when malformed',()=>{
  const n=guides,t=48,{buffer}=sample(n,t),tail=suffix(n)
  const bad=bytes=>{
    const payload=new Uint8Array(buffer.byteLength+bytes.length)
    payload.set(new Uint8Array(buffer))
    payload.set(bytes,buffer.byteLength)
    assert.throws(()=>fitSafeHair(payload,()=>assert.fail('unexpected scalp lookup')),/portrait colors/)
  }
  bad(tail.slice(0,1))
  bad(tail.slice(0,-1))
  bad(new Uint8Array([...tail,0]))
  for(const [i,v] of [[3,50],[7,1],[11,1],[15,1],[16,1],[18,3],[18,66],[19,5],[19,53],[20,3],[20,66],[18,24]]){
    const copy=tail.slice()
    copy[i]=v
    bad(copy)
  }
  for(const field of [4,8,12]){
    const copy=tail.slice()
    new DataView(copy.buffer).setUint32(field,field===4?0:0xffffff,true)
    bad(copy)
  }
  bad(tail.slice().fill(0,8,12))
  bad(tail.slice().fill(0,12,16))
  bad(tail.slice().fill(0,20+2*23))
  const weak=tail.slice()
  for(let i=11;i<n;i++)weak[21+i*2]=1
  bad(weak)
  for(let i=0;i<n;i++)weak[21+i*2]=255
  bad(weak)
  const view=new DataView(suffix(32768).buffer)
  assert.equal(view.byteLength,maxPigmentBytes)
  assert.equal(readPortraitPigment(view,0,32768,64).rows.length,65536)
  for(const [count,steps] of [[32768,24],[32769,64],[479,64]])
    assert.throws(()=>readPortraitPigment(view,0,count,steps),/portrait colors/)
})

test('discard a palette if the 20k budget removes its support',()=>{
  const n=20024,{buffer}=sample(n,48),tail=suffix(n)
  const used=new Set(Array.from({length:20000},(_,i)=>Math.floor(i*n/20000)))
  tail.fill(0,12,16)
  for(let i=0;i<n;i++)tail.set([used.has(i)?0:18,0],20+2*i)
  const payload=new Uint8Array(buffer.byteLength+tail.length)
  payload.set(new Uint8Array(buffer))
  payload.set(tail,buffer.byteLength)
  const {color,pigment}=fitSafeHair(payload,radius)
  assert.equal(color,'#05219a')
  assert.equal(pigment,undefined)
  // Keep the roots while dropping almost all the lowlight evidence.
  const low=suffix(n)
  for(let i=0;i<n;i++)low[21+i*2]=used.has(i)?1:255
  payload.set(low,buffer.byteLength)
  const rootOnly=fitSafeHair(payload,radius).pigment
  assert.equal(rootOnly.groom.rootColor,'#33261b')
  assert.equal(rootOnly.groom.accent,undefined)
  assert.equal(rootOnly.groom.edits,undefined)
})

test('review copies the current finish without binding its locks or disturbing the new solve',()=>{
  const groom={...settings('custom'),fit:{...fitDefaults},strandOnly:true,pending:false,
    width:120,density:20000,renderMode:'strands',endHeight:1250}
  const draft={color:'#201511',groom},before=structuredClone(draft)
  const look={hair:'studio',hairColor:'#dabf76',groom:{...settings('waves'),strandDetail:true,
    width:47,gloss:34,strandChroma:79,rootFade:6,tipFullness:71,rootColor:'#341911',rootLength:23,rootFeather:9,
    strandDepth:91,rootOffsets:[1,2],lockGroups:[{name:'Sides',guides:[3,5]}],guideWidths:[81,78],
    edits:[{op:'Pin',hits:[[1,1]]}],stiffness:99}}
  const choice=portraitChoice(groom,draft.color,undefined,look)
  assert.equal(choice.hasPortrait,false)
  assert.equal(choice.hasFinish,true)
  assert.equal(choice.useFinish,false)
  assert.deepEqual(draft,before)
  choice.select(draft,false,true)
  assert.equal(draft.color,look.hairColor)
  for(const key of ['width','gloss','strandDetail','rootFade','tipFullness','rootColor','rootLength','rootFeather','strandDepth','strandChroma'])
    assert.equal(groom[key],look.groom[key],key)
  for(const key of ['rootOffsets','guideWidths','lockGroups','libraryId'])assert.equal(key in groom,false)
  assert.deepEqual(motionSettings(groom),motionSettings(before.groom))
  validateGroom(groom,true)
  draft.color='#123456'
  choice.select(draft,false,false)
  assert.deepEqual(draft,before)
  choice.select(draft,false,true)
  assert.equal(draft.color,'#123456')
  assert.equal(look.hairColor,'#dabf76')
  assert.equal(portraitChoice(groom,draft.color,null,{...look,hair:'none'}),undefined)
})

test('portrait pigment overrides the current palette independently of strand shading',()=>{
  const groom=settings('waves'),draft={color:'#675645',groom},original=structuredClone(draft)
  const look={hair:'studio',hairColor:'#aabbcc',groom:{...settings('tail'),strandDetail:true,width:67,rootColor:'#804000',rootLength:17,gloss:25}}
  const match={color:'#debd76',groom:{rootColor:'#151515',rootLength:13,rootOffsets:[4],strandDetail:true,edits:[{op:'Tint',hits:[[0,.7]]}]}}
  const choice=portraitChoice(groom,draft.color,match,look)
  choice.select(draft,true,true)
  assert.equal(groom.rootColor,match.groom.rootColor)
  assert.equal(groom.width,67)
  assert.equal(groom.edits.length,1)
  draft.color='#345678'
  choice.select(draft,true,false)
  assert.equal(draft.color,'#345678')
  assert.equal(groom.width,original.groom.width)
  choice.select(draft,false,true)
  assert.equal(groom.rootColor,look.groom.rootColor)
  assert.equal(groom.edits.length,0)
  assert.equal('rootOffsets' in groom,false)
  choice.select(draft,false,false)
  assert.deepEqual(draft,original)
})
