import {test} from 'node:test'
import assert from 'node:assert/strict'
import {surfaceExposure,unwrapLips,estimateSurface,addGeneratedHeight,blendGenerated} from '../../src/lips/surface.js'
import {unpackLipMap} from '../../src/lips/map.js'

const count=512*256
const offset=(x,y)=>4*(512*y+x)
function synthetic(open=true){
  const width=128,height=96,data=new Uint8ClampedArray(width*height*4)
  const curve=dy=>[[10,38],[45,44+dy],[81,50+dy],[117,56]]
  const trace={upper:curve(-25),innerUpper:curve(open?-7:0),innerLower:curve(open?8:0),lower:curve(28)}
  const yAt=(line,x)=>{
    for(let j=1;j<line.length;j++){
      const [a,b]=line[j-1],[c,d]=line[j]
      if(x<=c)return b+(d-b)*(x-a)/(c-a)
    }
    return 0
  }
  for(let x=0;x<width;x++)for(let y=0;y<height;y++){
    const [a,b,c,d]=Object.values(trace).map(line=>yAt(line,x))
    const color=y<=a||y>=d?[0,255,0]:y<b?[152,52,72]:y>c?[210,128,120]:[255,255,255]
    data.set([...color,255],4*(x+y*width))
  }
  return {image:{width,height,data},trace}
}
test('normalized strips omit skin and the sloping opening and use separate tint estimates',()=>{
  for(const opened of [true,false]){
    const {image,trace}=synthetic(opened),result=unwrapLips(image,trace)
    assert.deepEqual(result.colors,[[152,52,72],[210,128,120]])
    const look=estimateSurface(result),{bytes,source}=unpackLipMap(look.lipMap)
    assert.equal(look.lipColor,'#983448')
    assert.equal(look.lipLowerColor,'#d28078')
    assert.equal(source,'photo')
    assert.ok(bytes.every((v,i)=>i%4===3?v===0:v===128))
    for(let side=0;side<2;side++){
      const region=result.chart.subarray(side*2*count,(side+1)*2*count)
      const expected=[...result.colors[side],255]
      assert.ok(region.every((v,i)=>v===expected[i%4]))
    }
  }
})
test('a crease changes relief and a reflected highlight changes wetness without bleaching pigment',()=>{
  const {image,trace}=synthetic(),result=unwrapLips(image,trace)
  for(let y=158;y<=214;y++){
    for(let x=271;x<=274;x++)result.chart.set([158,95,93],offset(x,y))
    for(let x=207;x<=213;x++)result.chart.set([255,244,233],offset(x,y))
  }
  const look=estimateSurface(result),{bytes}=unpackLipMap(look.lipMap)
  assert.ok(bytes[offset(272,180)]<90)
  const shine=offset(210,180)
  assert.ok(bytes[shine+3]>120)
  assert.ok(bytes[shine+2]<128)
  assert.equal(bytes[shine+1],128)
  assert.equal(look.lipLowerColor,'#d28078')
  assert.ok(bytes.subarray(0,count*2).every((v,i)=>v===(i%4===3?0:128)))
})
test('generated details affect relief only and bad data never replaces the local map',async()=>{
  const {image,trace}=synthetic(),look=estimateSurface(unwrapLips(image,trace))
  const raw=unpackLipMap(look.lipMap).bytes,rgba=new Uint8ClampedArray(count*4)
  for(let i=0;i<count;i++){
    const value=128+23*Math.sin((i%512)*.7+.1*Math.floor(i/512))
    rgba.set([value,value,value,255],4*i)
  }
  const generated=addGeneratedHeight(look,rgba)
  const {source,bytes}=unpackLipMap(generated.lipMap)
  assert.equal(source,'generated')
  assert.ok(bytes.some((v,i)=>v!==raw[i]))
  assert.ok(bytes.every((v,i)=>i%4===0||v===raw[i]))
  assert.equal(bytes[offset(42,127)],128)
  assert.equal(bytes[offset(42,128)],128)
  rgba.fill(128,0,count*2)
  for(let i=3;i<count*2;i+=4)rgba[i]=255
  assert.throws(()=>addGeneratedHeight(look,rgba),/usable/)
  for(let i=0;i<count*4;i+=4)rgba[i]=214
  assert.throws(()=>addGeneratedHeight(look,rgba),/grayscale/)
  await assert.rejects(blendGenerated(look,'https://invalid.invalid'),/Expected/)
  assert.equal(unpackLipMap(look.lipMap).source,'photo')
})
test('reject missing strips, transparent and inverted marks',()=>{
  const {image,trace}=synthetic()
  assert.throws(()=>unwrapLips(image,{...trace,upper:trace.innerUpper}),/visible surface/)
  assert.throws(()=>unwrapLips(image,{...trace,upper:[...trace.upper].reverse()}),/order/)
  image.data.fill(0)
  assert.throws(()=>unwrapLips(image,trace),/visible surface/)
})

test('surface exposure responds to gap and thickness independently of camera roll',()=>{
  const level=dy=>[[0,0],[25,dy],[50,dy],[75,dy],[100,0]]
  const trace={upper:level(-22),innerUpper:level(0),innerLower:level(0),lower:level(12)}
  assert.equal(surfaceExposure(trace),0)
  trace.innerUpper=level(-12)
  assert.equal(surfaceExposure(trace),.74)
  trace.innerUpper=level(0)
  trace.lower=level(21)
  const tilted=Object.fromEntries(Object.entries(trace).map(([key,line])=>
    [key,line.map(([x,y])=>[400+4*x-3*y,100+3*x+4*y])]))
  assert.ok(Math.abs(surfaceExposure(tilted)-.5)<1e-6)
  assert.equal(surfaceExposure(trace),surfaceExposure(tilted))
})
