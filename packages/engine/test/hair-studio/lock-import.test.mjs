import test from 'node:test'
import assert from 'node:assert/strict'
import {compressSolve,guides,stride} from '../../src/hair-studio/curves.js'
import {decodeAsset,encodeAsset} from '../../src/hair-studio/import.js'

const triangle={positions:Float32Array.of(0,0,0,1,0,0,0,1,0),indices:Uint32Array.of(0,1,2)}
function input(guideCount=2,renderCount=3){
  const result={}
  for(const [prefix,count] of [['guide',guideCount],['render',renderCount]]){
    const p=new Float32Array(count*6)
    for(let i=0;i<count;i++){
      const x=i/100000
      p.set([x,.01,.1,x,.02,-.1],i*6)
    }
    result[prefix+'Positions']=p
    result[prefix+'Count']=count
    result[prefix+'Offsets']=Int32Array.from({length:count+1},(_,i)=>i*2)
    result[prefix+'LockId']=Int32Array.from({length:count},(_,i)=>i-1)
  }
  return result
}

test('lock labels follow the exact retained source curves at both import caps',()=>{
  for(const raw of [input(guides+13,3),input(2,20007)]){
    const solved=compressSolve(raw)
    for(const [prefix,paths,cap] of [['guide',solved.src,guides],['render',solved.fibers,20000]]){
      const total=raw[prefix+'Count'],count=Math.min(total,cap),ids=solved[prefix+'LockId']
      assert.ok(ids instanceof Int32Array)
      assert.equal(ids.length,count)
      for(let i=0;i<count;i++){
        const k=Math.floor(i*total/count)
        assert.equal(ids[i],k-1)
        assert.equal(paths[i*stride],raw[prefix+'Positions'][6*k])
      }
    }
  }
})

test('shared and signed labels survive HAI2 with odd fiber counts without changing editable links',()=>{
  const raw=input()
  raw.guideLockId.set([17,17])
  raw.renderLockId.set([-2147483648,0,2147483647])
  const labeled=compressSolve(raw)
  delete raw.guideLockId
  delete raw.renderLockId
  const legacy=compressSolve(raw)
  for(const name of ['src','fibers','links'])assert.deepEqual(labeled[name],legacy[name])
  const asset={...triangle,...labeled},bytes=encodeAsset(asset)
  assert.equal(new Uint32Array(bytes,0,1)[0],0x48414932)
  assert.equal(bytes.byteLength,encodeAsset({...triangle,...legacy}).byteLength+5*4)
  const view=new Uint8Array(bytes.byteLength+3)
  view.set(new Uint8Array(bytes),3)
  const loaded=decodeAsset(view.subarray(3))
  assert.deepEqual(loaded,asset)
  assert.deepEqual(encodeAsset(loaded),bytes)
})

test('independently constructed HAI1 geometry and solved assets retain their original bytes',()=>{
  for(const solved of [false,true]){
    const {positions,indices}=triangle,n=solved?stride*2:0,m=solved?3:0
    const buf=new ArrayBuffer(20+(positions.length+indices.length+n+m*stride)*4+m*2)
    new Uint32Array(buf,0,5).set([0x48414931,positions.length,indices.length,n,m])
    new Float32Array(buf,20,9).set(positions)
    new Uint32Array(buf,56,3).set(indices)
    if(solved){
      new Float32Array(buf,68,n).fill(.1)
      new Float32Array(buf,68+4*n,m*stride).fill(.2)
      new Uint16Array(buf,buf.byteLength-6).set([1,0,1])
    }
    const decoded=decodeAsset(buf)
    assert.equal(decoded.guideLockId,undefined)
    assert.equal(decoded.renderLockId,undefined)
    assert.deepEqual(encodeAsset(decoded),buf)
  }
})

test('reject mismatched labels, malformed lengths and invalid guide references',()=>{
  const raw=input(),asset={...triangle,...compressSolve(raw)}
  for(const bad of [{guideLockId:undefined},{renderLockId:new Int32Array(2)},{renderLockId:new Uint32Array(3)}]){
    assert.throws(()=>compressSolve({...raw,...bad}),/lock IDs/)
    assert.throws(()=>encodeAsset({...asset,...bad}),/lock IDs/)
  }
  assert.throws(()=>compressSolve({...raw,renderCount:4}),/curve counts/)
  assert.throws(()=>encodeAsset({...asset,fibers:asset.fibers.subarray(stride)}),/curve counts/)
  const buf=encodeAsset(asset)
  const extended=new Uint8Array(buf.byteLength+2)
  extended.set(new Uint8Array(buf))
  for(const bad of [buf.slice(0,16),buf.slice(0,-4),extended]){
    assert.throws(()=>decodeAsset(bad),/Invalid wig/)
  }
  new Uint16Array(buf,buf.byteLength-2)[0]=raw.guideCount
  assert.throws(()=>decodeAsset(buf),/Corrupt hair geometry/)
})
