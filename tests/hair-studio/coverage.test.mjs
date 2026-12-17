import test from 'node:test'
import assert from 'node:assert/strict'
import {N,stride,settings,smoothLongLocks,combCrown,style,children,validateGroom} from '../../src/hair-studio/curves.js'
import {strands} from '../../src/hair-studio/render.js'

function traces(){
  const a=new Float32Array(6*stride)
  for(let i=0;i<6;i++){
    const side=i%2?1:-1
    for(let j=0;j<N;j++){
      const k=i*stride+j*3,t=j/(N-1)
      a[k]=side*(.004+.002*i+.088*t)
      a[k+1]=1.718-(i<2?.35:i<4?.021:.088)*t
      a[k+2]=.06+(i>=4?.05:-.04)*t
    }
  }
  return a
}
const roots=a=>a.filter((v,i)=>i%stride<3)
test('extending a short trace preserves its own root for both guides and fibers',()=>{
  const a=traces(),before=roots(a)
  smoothLongLocks(a)
  assert.deepEqual(roots(a),before)
  assert.ok(a[3*stride-2]<1.405)
  combCrown(a)
  assert.deepEqual(roots(a),before)
  assert.ok(a.every(Number.isFinite))
})
test('a short cut without longer neighbors keeps its shape',()=>{
  const a=traces().slice(2*stride),original=a.slice()
  combCrown(a,true)
  assert.deepEqual(a,original)
})
test('combed bangs, interior coverage and rendering preserve bindings and indexing',()=>{
  const a=traces(),before=roots(a)
  combCrown(a,true)
  assert.deepEqual(roots(a),before)
  const s={...settings('custom'),density:6,fit:{comb:true,bangs:true}}
  const base={src:a,fibers:a,links:Uint16Array.of(0,1,2,3,4,5),fiberRoots:before}
  const styled=style(base,s,before)
  const f=children(base,styled,s)
  assert.deepEqual(roots(f.out),before)
  assert.deepEqual(f.ids,base.links)
  assert.ok(f.inner.some(Boolean)&&f.inner.some(x=>!x))
  assert.deepEqual(f,children(base,styled,s))
  const view=strands(base,styled,s)
  try{
    const idx=view.mesh.geometry.index.array
    const order=Array.from(f.ids,(_,i)=>idx[i*6*(N-1)]/(2*N))
    assert.deepEqual(order.slice().sort(),[0,1,2,3,4,5])
    const flags=order.map(i=>f.inner[i])
    assert.deepEqual(flags,flags.slice().sort().reverse())
  }finally{view.dispose()}
  s.fit.comb=false
  assert.equal(children(base,styled,s).inner,null)
})
test('legacy fit settings load and malformed grooming options fail',()=>{
  const g={...settings('custom'),pending:false,fit:{scale:100,height:100,depth:100,pitch:0,yaw:0,x:0,y:0,z:0,parting:0}}
  validateGroom(g,true)
  for(const key of ['comb','bangs'])assert.throws(()=>validateGroom({...g,fit:{...g.fit,[key]:'yes'}},true))
})
