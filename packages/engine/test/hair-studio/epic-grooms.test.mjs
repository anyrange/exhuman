import test from 'node:test'
import assert from 'node:assert/strict'
import {bindEpicRoots,decodeEpicGroom,prepareEpicGroom} from '../../src/hair-studio/epic-grooms.ts'
import {children,cuts,N,preset,settings,stride,style,validateGroom} from '../../src/hair-studio/curves.ts'
import catalog from '../../../setup/epic-grooms.json' with {type:'json'}
import runtime from '../../../setup/epic-runtime.json' with {type:'json'}

// Only synthetic curves. No installed private pack is needed for the tests.
const count=20000,guides=480
const linksAt=(count+guides)*stride*4,rootsAt=linksAt+count*(N+2)
function fixture(){
  const bytes=new ArrayBuffer(rootsAt+(count+guides)*12)
  const bindings=new Uint16Array(bytes,rootsAt)
  for(let i=0;i<bindings.length;i+=6)bindings.set([0,1,2,21845,21845,21845],i)
  const pos=new Float32Array(bytes,0,stride)
  for(let i=0;i<N;i++)pos[i*3+1]=1.6+.01*i/N
  new Uint8Array(bytes,linksAt+count*2,N).fill(176)
  return bytes
}

test('optional local cuts validate separately and retain authored strands and widths',async t=>{
  const fetch=t.mock.method(globalThis,'fetch',async()=>new Response(fixture(),{
    headers:{'content-type':'application/octet-stream'}
  }))
  for(const cut of Object.keys(catalog)){
    assert.ok(!Object.hasOwn(cuts,cut))
    assert.ok(!runtime.some(key=>key.includes(cut)))
    const s=settings(cut)
    validateGroom(s,false)
    assert.throws(()=>preset(cut),/not loaded/)
    await Promise.all([prepareEpicGroom(cut),prepareEpicGroom(cut)])
    const base=preset(cut)
    const roots=base.src.filter((_,i)=>i%stride<3)
    const result=children(base,style(base,s,roots),s,1)
    assert.deepEqual(result.out,base.fibers.slice(0,stride))
    assert.deepEqual(result.widths,base.widths.slice(0,N))
  }
  assert.equal(fetch.mock.callCount(),Object.keys(catalog).length)
})

test('local roots follow their triangle on the active head and bind guides after fibers',()=>{
  const base=decodeEpicGroom(fixture())
  base.anchors.set([1,2,0,65535,0,0],count*6)
  const body={anchor:[0,0,0,3,0,0,0,6,0]},head={anchor:[0,0,0,6,0,0,0,9,0]}
  const out=new Float32Array(3),bind=bindEpicRoots(base,body)
  bind(out)
  assert.deepEqual([...out],[1,2,0])
  bind(out,head)
  assert.deepEqual([...out],[2,3,0])
  bindEpicRoots(base,body,count)(out,head)
  assert.deepEqual([...out],[6,0,0])
})

test('corrupt local files fail before a groom is activated',()=>{
  const bytes=fixture()
  assert.throws(()=>decodeEpicGroom(bytes.slice(0,24)),/size/)
  const links=new Uint16Array(bytes,linksAt,count)
  links[0]=guides
  assert.throws(()=>decodeEpicGroom(bytes),/geometry/)
  links[0]=0
  new Float32Array(bytes,0,1)[0]=NaN
  assert.throws(()=>decodeEpicGroom(bytes),/geometry/)
  new Uint16Array(bytes,rootsAt,1)[0]=24049
  assert.throws(()=>decodeEpicGroom(bytes),/root binding/)
})
