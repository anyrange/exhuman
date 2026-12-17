import test from 'node:test'
import assert from 'node:assert/strict'
import {Object3D,OrthographicCamera,PerspectiveCamera,Vector3} from 'three'
import {N,stride,settings,style,validateGroom} from '../../src/hair-studio/curves.js'
import {commitShape} from '../../src/hair-studio/shape-stroke.js'
import {sculptStroke} from '../../src/hair-studio/sculpt.js'

// Five fibers, including one down the part, a hidden guide and one well
// outside the brush. Fold the ends back over the crown in projection.
function fixture(perspective=false){
  const camera=perspective?new PerspectiveCamera(22.62,1,.01,2):new OrthographicCamera(-.2,.2,.2,-.2,.01,2)
  camera.position.z=1
  camera.updateMatrixWorld()
  const root=new Object3D()
  root.rotation.set(.04,-.52,.13)
  root.scale.setScalar(.95)
  root.updateMatrixWorld()
  const local=root.matrixWorld.clone().invert()
  const src=new Float32Array(5*stride)
  for(let id=0;id<5;id++)for(let j=0;j<N;j++){
    const x=[-.022,0,.022,.022,.15][id],y=(4-Math.min(j,26-j))*.010
    new Vector3(x,y,id===3?-.08:0).applyMatrix4(local).toArray(src,id*stride+j*3)
  }
  const base={src,strandOnly:true},roots=src.filter((_,k)=>k%stride<3)
  const groom=settings(),styled=style(base,groom,roots)
  styled.zones=Uint8Array.of(1,1,1,2,3)
  const press={x:200,y:200},hits=[0,1,2].map(id=>({id,station:4}))
  const run=(dx,dy,opts={})=>{
    const ui={size:80,strength:100,tool:'Part',...opts}
    const move=sculptStroke(styled,ui,{w:400,h:400},hits,camera,root)
    return move([press,{x:press.x+dx,y:press.y+dy}])
  }
  function vertex(out,id,j){
    return new Vector3().fromArray(out,id*stride+j*3).applyMatrix4(root.matrixWorld).project(camera)
  }
  function apply(stroke){
    const copy=structuredClone(groom)
    commitShape(copy,stroke)
    validateGroom(copy,false)
    return style(base,JSON.parse(JSON.stringify(copy)),roots).out
  }
  return {src,run,apply,vertex}
}

for(const perspective of [false,true])test('Part opens symmetrically, lifts both sides and preserves the anchored return in '+(perspective?'perspective':'orthographic'),()=>{
  const {run,apply,src,vertex}=fixture(perspective)
  const result=apply(run(16,-8,{through:true}))
  for(let id=0;id<5;id++){
    for(const j of [0,22,23]){
      const k=id*stride+3*j
      assert.deepEqual(result.slice(k,k+3),src.slice(k,k+3))
    }
    const delta=vertex(result,id,4).sub(vertex(src,id,4))
    if(id===4){assert.equal(delta.length(),0);continue}
    assert.ok(Math.abs(delta.z)<.00001)
    assert.ok(delta.y>.03)
    if(id===1)assert.ok(Math.abs(delta.x)<.00005)
    else assert.ok(delta.x*(id===0?-1:1)>.032)
  }
  const inward=apply(run(-800,0,{through:true}))
  for(const id of [0,2]){
    const p=vertex(inward,id,4),q=vertex(src,id,4)
    assert.ok(Math.abs(p.x)<Math.abs(q.x)&&p.x*q.x>0)
  }
})

test('Part and Sculpt use the selected guides, depth and section, and ignore clicks',()=>{
  const {run,apply,vertex,src}=fixture()
  for(const tool of ['Sculpt','Part']){
    assert.equal(run(.3,0,{tool}),undefined)
    assert.equal(run(10,5,{tool,guideFilter:new Set()}),undefined)
    assert.equal(run(10,5,{tool,zone:2}),undefined)
    const hidden=run(10,5,{tool,through:true,zone:2})
    assert.deepEqual(hidden.hits.map(([id])=>id),[3])
    const visible=run(10,5,{tool,through:true,guideFilter:new Set([0,1,2])})
    const out=apply(visible)
    assert.deepEqual(out.slice(3*stride),src.slice(3*stride))
    const left=vertex(out,0,4).x-vertex(src,0,4).x
    assert.equal(left>0,tool==='Sculpt')
    assert.ok(vertex(out,2,4).x>vertex(src,2,4).x)
  }
})
